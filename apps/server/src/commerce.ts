import { createHash } from "node:crypto";
import { db, Prisma } from "@twiggy/database";
import { z } from "zod";
import type { AuthUser } from "./auth";
import { ApiError } from "./errors";
import { dishDto } from "./catalog";
import {
  calculateTotals,
  commercePolicy,
  deliveryEstimate,
  taxFor,
  canonicalAllergen,
} from "./commerce-policy";

const id = z.string().min(1).max(100);
const deltaSchema = z
  .object({
    dishId: id,
    delta: z
      .number()
      .int()
      .min(-99)
      .max(99)
      .refine((v) => v !== 0),
  })
  .strict();
const setSchema = z
  .object({ quantity: z.number().int().min(0).max(99) })
  .strict();
const addSchema = z
  .object({ dishId: id, quantity: z.number().int().min(1).max(99).default(1) })
  .strict();
const orderSchema = z
  .object({
    idempotencyKey: z.uuid(),
    cartVersion: z.number().int().nonnegative(),
    quoteToken: z.string().regex(/^[a-f0-9]{64}$/),
    kitchenNote: z.string().trim().max(500).default(""),
  })
  .strict();
const orderInclude = {
  items: true,
  confirmation: true,
  events: { orderBy: { createdAt: "asc" as const } },
};
export function dietaryIssue(
  dish: { vegType: string; jainFriendly: boolean; allergens: string[] },
  profile: { diet: string; allergens: string[] },
) {
  if (profile.diet === "veg" && dish.vegType !== "veg")
    return "This dish does not match your vegetarian preference.";
  if (profile.diet === "jain" && (dish.vegType !== "veg" || !dish.jainFriendly))
    return "This dish is not marked Jain-friendly.";
  if (profile.diet === "eggetarian" && dish.vegType === "nonveg")
    return "This dish does not match your eggetarian preference.";
  const excluded = profile.allergens.map(canonicalAllergen);
  if (dish.allergens.some((a) => excluded.includes(canonicalAllergen(a))))
    return "This dish contains an allergen listed in your profile.";
  return null;
}

export async function cartView(
  userId: string,
  client: Prisma.TransactionClient = db,
) {
  const cart = await client.cart.findUnique({
    where: { userId },
    include: {
      items: {
        include: { dish: { include: { restaurant: true } } },
        orderBy: { id: "asc" },
      },
    },
  });
  const profile = await client.userProfile.findUnique({ where: { userId } });
  if (!cart || !profile) throw new ApiError(404, "Cart or profile not found.");
  const issues: string[] = [];
  const policy = commercePolicy();
  const lines = cart.items.map((x) => ({
    unitPricePaise: x.dish.pricePaise,
    quantity: x.quantity,
  }));
  const subtotalPaise = lines.reduce(
    (s, x) => s + x.unitPricePaise * x.quantity,
    0,
  );
  if (!lines.length) issues.push("Your cart is empty.");
  const restaurantIds = new Set(cart.items.map((x) => x.dish.restaurantId));
  if (restaurantIds.size > 1)
    issues.push(
      "Use one restaurant per order. Remove items from the other restaurant.",
    );
  for (const x of cart.items) {
    if (!x.dish.available || !x.dish.restaurant.active)
      issues.push(`${x.dish.name} is unavailable.`);
    if (!x.dish.restaurant.isOpen)
      issues.push(`${x.dish.restaurant.name} is closed.`);
    const restriction = dietaryIssue(x.dish, profile);
    if (restriction) issues.push(`${x.dish.name}: ${restriction}`);
  }
  let estimate: ReturnType<typeof deliveryEstimate> | null = null;
  const restaurant = cart.items[0]?.dish.restaurant;
  if (lines.length) {
    if (!profile.deliveryAddress || !profile.city)
      issues.push("Save your delivery address and city in your profile.");
    if (
      restaurant &&
      profile.city &&
      profile.city.toLowerCase() !== restaurant.city.toLowerCase()
    )
      issues.push("Delivery city must match the restaurant city.");
    if (profile.latitude === null || profile.longitude === null)
      issues.push(
        "Save your delivery latitude and longitude for a delivery quote.",
      );
    else if (
      restaurant?.lat !== null &&
      restaurant?.lng !== null &&
      restaurant
    ) {
      estimate = deliveryEstimate(
        { lat: restaurant.lat, lng: restaurant.lng },
        { lat: profile.latitude, lng: profile.longitude },
        Math.max(...cart.items.map((x) => x.dish.prepMinutes)),
        policy,
      );
      if (!estimate.deliverable)
        issues.push("Your delivery location is outside the service radius.");
    }
  }
  const totals =
    estimate || !lines.length
      ? calculateTotals(lines, estimate?.distanceKm ?? 0, policy)
      : {
          subtotalPaise,
          foodTaxPaise: taxFor(subtotalPaise, policy.taxBps),
          deliveryTaxPaise: 0,
          taxPaise: taxFor(subtotalPaise, policy.taxBps),
          deliveryFeePaise: null,
          totalPaise: null,
          policy: {
            version: policy.version,
            taxBps: policy.taxBps,
            deliveryTaxBps: policy.deliveryTaxBps,
            baseDeliveryPaise: policy.baseDeliveryPaise,
            includedKm: policy.includedKm,
            perKmPaise: policy.perKmPaise,
          },
        };
  const quoteToken = createHash("sha256")
    .update(
      JSON.stringify({
        version: cart.version,
        lines: cart.items.map((x) => [x.dishId, x.quantity, x.dish.pricePaise]),
        totals,
        latitude: profile.latitude,
        longitude: profile.longitude,
        address: profile.deliveryAddress,
        city: profile.city,
      }),
    )
    .digest("hex");
  return {
    id: cart.id,
    version: cart.version,
    restaurantId: restaurant?.id ?? null,
    restaurantName: restaurant?.name ?? null,
    items: cart.items.map((x) => ({
      item: dishDto(x.dish),
      quantity: x.quantity,
      lineTotalPaise: x.quantity * x.dish.pricePaise,
    })),
    ...totals,
    distanceKm: estimate?.distanceKm ?? null,
    etaMinutes: estimate?.etaMinutes ?? null,
    travelMinutes: estimate?.travelMinutes ?? null,
    prepMinutes: estimate?.prepMinutes ?? null,
    checkoutReady: issues.length === 0,
    issues: [...new Set(issues)],
    quoteToken,
  };
}

async function mutateCart(
  user: AuthUser,
  dishId: string,
  quantity: number,
  mode: "delta" | "set",
) {
  await db.$transaction(async (tx) => {
    const cart = await tx.cart.update({
      where: { userId: user.id },
      data: { version: { increment: 1 } },
    });
    const old = await tx.cartItem.findUnique({
      where: { cartId_dishId: { cartId: cart.id, dishId } },
    });
    const target = mode === "set" ? quantity : (old?.quantity ?? 0) + quantity;
    if (target > 99) throw new ApiError(400, "Maximum quantity is 99.");
    // Removal must remain possible even after a restaurant closes or a dish is retired.
    if (target <= 0) {
      await tx.cartItem.deleteMany({
        where: { cartId: cart.id, userId: user.id, dishId },
      });
      return;
    }
    if (target > (old?.quantity ?? 0)) {
      const dish = await tx.dish.findUnique({
        where: { id: dishId },
        include: { restaurant: true },
      });
      if (!dish || !dish.available || !dish.restaurant.active)
        throw new ApiError(404, "Dish is unavailable.");
      if (!dish.restaurant.isOpen)
        throw new ApiError(
          409,
          "This restaurant is closed and cannot take orders.",
        );
      const another = await tx.cartItem.findFirst({
        where: {
          cartId: cart.id,
          userId: user.id,
          dish: { restaurantId: { not: dish.restaurantId } },
        },
      });
      if (another)
        throw new ApiError(
          409,
          "Your cart contains another restaurant. Clear it before switching kitchens.",
        );
      const profile = await tx.userProfile.findUniqueOrThrow({
        where: { userId: user.id },
      });
      const issue = dietaryIssue(dish, profile);
      if (issue) throw new ApiError(409, issue);
    }
    await tx.cartItem.upsert({
      where: { cartId_dishId: { cartId: cart.id, dishId } },
      create: { cartId: cart.id, userId: user.id, dishId, quantity: target },
      update: { quantity: target },
    });
  });
  return cartView(user.id);
}

async function createOrder(user: AuthUser, input: unknown) {
  const data = orderSchema.parse(input);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Cart" WHERE "userId"=${user.id} FOR UPDATE`;
    const existing = await tx.order.findUnique({
      where: {
        userId_idempotencyKey: {
          userId: user.id,
          idempotencyKey: data.idempotencyKey,
        },
      },
      include: orderInclude,
    });
    if (existing) return existing;
    // Keep the address/diet snapshot stable through quote verification and insert.
    await tx.$queryRaw`SELECT "userId" FROM "UserProfile" WHERE "userId"=${user.id} FOR SHARE`;
    // Prices and open status cannot change during the quote-to-order transaction.
    await tx.$queryRaw`SELECT d."id" FROM "Dish" d JOIN "CartItem" ci ON ci."dishId"=d."id" JOIN "Restaurant" r ON r."id"=d."restaurantId" WHERE ci."userId"=${user.id} FOR SHARE OF d,r`;
    const quote = await cartView(user.id, tx);
    if (
      quote.version !== data.cartVersion ||
      quote.quoteToken !== data.quoteToken
    )
      throw new ApiError(
        409,
        "Your cart, location, or pricing changed. Refresh and review the new quote.",
      );
    if (
      !quote.checkoutReady ||
      quote.totalPaise === null ||
      quote.deliveryFeePaise === null
    )
      throw new ApiError(409, quote.issues.join(" "));
    const profile = await tx.userProfile.findUniqueOrThrow({
      where: { userId: user.id },
    });
    const policy = commercePolicy();
    const now = new Date();
    const order = await tx.order.create({
      data: {
        userId: user.id,
        idempotencyKey: data.idempotencyKey,
        subtotalPaise: quote.subtotalPaise,
        taxPaise: quote.taxPaise,
        totalPaise: quote.totalPaise,
        deliveryFeePaise: quote.deliveryFeePaise,
        pricingSnapshot: {
          ...quote.policy,
          foodTaxPaise: quote.foodTaxPaise,
          deliveryTaxPaise: quote.deliveryTaxPaise,
        },
        distanceKm: quote.distanceKm,
        etaMinutes: quote.etaMinutes,
        latitude: profile.latitude,
        longitude: profile.longitude,
        deliveryAddress: profile.deliveryAddress,
        city: profile.city,
        kitchenNote: data.kitchenNote,
        simulated: policy.simulatorEnabled,
        nextTransitionAt: policy.simulatorEnabled
          ? new Date(now.getTime() + policy.stageSeconds.PLACED * 1000)
          : null,
        items: {
          create: quote.items.map((x) => ({
            dishId: x.item.id,
            name: x.item.name,
            unitPricePaise: x.item.pricePaise,
            quantity: x.quantity,
          })),
        },
        confirmation: { create: {} },
        events: { create: { status: "PLACED", source: "USER" } },
      },
      include: orderInclude,
    });
    await tx.cartItem.deleteMany({
      where: { cartId: quote.id, userId: user.id },
    });
    await tx.cart.update({
      where: { userId: user.id },
      data: { version: { increment: 1 } },
    });
    return order;
  });
}

async function cancelOrder(user: AuthUser, orderId: string, input: unknown) {
  const { reason } = z
    .object({
      reason: z.string().trim().max(300).default("Cancelled by customer"),
    })
    .strict()
    .parse(input);
  return db.$transaction(async (tx) => {
    const current = await tx.order.findFirst({
      where: { id: orderId, userId: user.id },
    });
    if (!current) throw new ApiError(404, "Order not found.");
    if (current.status === "CANCELLED")
      return tx.order.findUnique({
        where: { id: orderId },
        include: orderInclude,
      });
    const cancelled = await tx.order.updateMany({
      where: {
        id: orderId,
        userId: user.id,
        status: { in: ["PLACED", "ACCEPTED"] },
      },
      data: {
        status: "CANCELLED",
        statusUpdatedAt: new Date(),
        nextTransitionAt: null,
        cancellationReason: reason,
      },
    });
    if (!cancelled.count)
      throw new ApiError(
        409,
        "Only placed or accepted orders can be cancelled. Preparation has already started.",
      );
    await tx.orderStatusEvent.create({
      data: { orderId, userId: user.id, status: "CANCELLED", source: "USER" },
    });
    return tx.order.findFirst({
      where: { id: orderId, userId: user.id },
      include: orderInclude,
    });
  });
}

export async function commerceOperation(
  user: AuthUser,
  method: string,
  path: string[],
  input?: unknown,
): Promise<{ handled: false } | { handled: true; data: unknown }> {
  const [resource, resourceId, child] = path;
  if (resource === "cart") {
    if (path.length === 1 && method === "GET")
      return { handled: true, data: await cartView(user.id) };
    if (path.length === 1 && method === "PATCH") {
      const data = deltaSchema.parse(input);
      return {
        handled: true,
        data: await mutateCart(user, data.dishId, data.delta, "delta"),
      };
    }
    if (path.length === 1 && method === "DELETE") {
      z.object({}).strict().parse(input);
      await db.$transaction(async (tx) => {
        const cart = await tx.cart.update({
          where: { userId: user.id },
          data: { version: { increment: 1 } },
        });
        await tx.cartItem.deleteMany({
          where: { cartId: cart.id, userId: user.id },
        });
      });
      return { handled: true, data: await cartView(user.id) };
    }
    if (resourceId === "items") {
      if (path.length === 2 && method === "POST") {
        const data = addSchema.parse(input);
        return {
          handled: true,
          data: await mutateCart(user, data.dishId, data.quantity, "delta"),
        };
      }
      if (path.length === 3 && method === "PUT") {
        const data = setSchema.parse(input);
        return {
          handled: true,
          data: await mutateCart(user, id.parse(child), data.quantity, "set"),
        };
      }
      if (path.length === 3 && method === "DELETE") {
        z.object({}).strict().parse(input);
        return {
          handled: true,
          data: await mutateCart(user, id.parse(child), 0, "set"),
        };
      }
    }
  }
  if (resource === "orders") {
    if (path.length === 1 && method === "POST")
      return { handled: true, data: await createOrder(user, input) };
    if (path.length === 1 && method === "GET")
      return {
        handled: true,
        data: await db.order.findMany({
          where: { userId: user.id },
          include: orderInclude,
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
      };
    if (path.length === 2 && method === "GET") {
      const order = await db.order.findFirst({
        where: { id: resourceId, userId: user.id },
        include: orderInclude,
      });
      if (!order) throw new ApiError(404, "Order not found.");
      return { handled: true, data: order };
    }
    if (path.length === 3 && child === "cancel" && method === "POST")
      return {
        handled: true,
        data: await cancelOrder(user, resourceId, input),
      };
  }
  return { handled: false };
}
