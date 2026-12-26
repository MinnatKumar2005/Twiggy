import { createHash, randomBytes } from "node:crypto";
import { db, Prisma } from "@twiggy/database";
import { z } from "zod";
import type { AuthUser } from "./auth";
import { ApiError } from "./errors";
import { dishDto } from "./catalog";
import {
  restrictionIssue,
  restrictionsSchema,
  type Restrictions,
} from "./restrictions";
import { dietaryIssue, HIGH_VALUE_THRESHOLD_PAISE } from "./safety";
import { orderSnapshot } from "./orders";
import {
  calculateTotals,
  commercePolicy,
  deliveryEstimate,
  taxFor,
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
    confirmationId: z.string().regex(/^cf_[A-Za-z0-9_-]{43}$/),
    confirmed: z.literal(true),
    additionalConfirmed: z.boolean().default(false),
    kitchenNote: z.string().trim().max(500).default(""),
  })
  .strict();
const orderInclude = {
  items: true,
  confirmation: true,
  events: { orderBy: { createdAt: "asc" as const } },
};
export { dietaryIssue } from "./safety";

export async function cartView(
  userId: string,
  client: Prisma.TransactionClient = db,
  restrictions: Restrictions = {},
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
    const activeIssue = restrictionIssue(x.dish, restrictions);
    if (activeIssue) issues.push(`${x.dish.name}: ${activeIssue}`);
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
  if (
    totals.totalPaise !== null &&
    restrictions.budgetPaise !== undefined &&
    totals.totalPaise > restrictions.budgetPaise
  )
    issues.push(
      "Order exceeds the conversation budget, including taxes and delivery.",
    );
  if (
    estimate &&
    restrictions.maxEtaMinutes !== undefined &&
    estimate.etaMinutes > restrictions.maxEtaMinutes
  )
    issues.push("Delivery exceeds the requested ETA limit.");
  const quoteToken = createHash("sha256")
    .update(
      JSON.stringify({
        version: cart.version,
        lines: cart.items.map((x) => [
          x.dishId,
          x.dish.restaurantId,
          x.dish.name,
          x.quantity,
          x.dish.pricePaise,
          x.dish.vegType,
          x.dish.jainFriendly,
          x.dish.allergenInfoKnown,
          [...x.dish.allergens].sort(),
        ]),
        diet: profile.diet,
        allergens: [...profile.allergens].sort(),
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
    restaurantCuisine: restaurant?.cuisine ?? null,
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
  restrictions: Restrictions = {},
) {
  await db.$transaction(async (tx) => {
    const cart = await tx.cart.update({
      where: { userId: user.id },
      data: { version: { increment: 1 } },
    });
    await tx.$queryRaw`SELECT "userId" FROM "UserProfile" WHERE "userId"=${user.id} FOR SHARE`;
    await tx.$queryRaw`SELECT "id" FROM "Dish" WHERE "id"=${dishId} FOR SHARE`;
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
      const activeIssue = restrictionIssue(dish, restrictions);
      if (activeIssue) throw new ApiError(409, activeIssue);
    }
    await tx.cartItem.upsert({
      where: { cartId_dishId: { cartId: cart.id, dishId } },
      create: { cartId: cart.id, userId: user.id, dishId, quantity: target },
      update: { quantity: target },
    });
  });
  return cartView(user.id, db, restrictions);
}

export async function createOrderPreview(
  user: AuthUser,
  restrictions: Restrictions = {},
) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Cart" WHERE "userId"=${user.id} FOR UPDATE`;
    await tx.$queryRaw`SELECT "userId" FROM "UserProfile" WHERE "userId"=${user.id} FOR SHARE`;
    await tx.$queryRaw`SELECT d."id" FROM "Dish" d JOIN "CartItem" ci ON ci."dishId"=d."id" JOIN "Restaurant" r ON r."id"=d."restaurantId" WHERE ci."userId"=${user.id} FOR SHARE OF d,r`;
    const cart = await cartView(user.id, tx, restrictions);
    const profile = await tx.userProfile.findUniqueOrThrow({
      where: { userId: user.id },
    });
    if (cart.totalPaise !== null && cart.totalPaise > profile.budgetPaise) {
      cart.issues.push(
        "Order exceeds your budget, including taxes and delivery.",
      );
      cart.checkoutReady = false;
    }
    const requiresAdditionalConfirmation =
      cart.totalPaise !== null && cart.totalPaise > HIGH_VALUE_THRESHOLD_PAISE;
    const preview =
      cart.checkoutReady && cart.totalPaise !== null
        ? await tx.orderPreview.create({
            data: {
              id: `cf_${randomBytes(32).toString("base64url")}`,
              userId: user.id,
              cartVersion: cart.version,
              quoteToken: cart.quoteToken,
              totalPaise: cart.totalPaise,
              snapshot: JSON.parse(JSON.stringify({ ...cart, restrictions })),
              requiresAdditionalConfirmation,
              expiresAt: new Date(Date.now() + 300000),
            },
          })
        : null;
    return {
      cart,
      preview_id: preview?.id ?? null,
      confirmation_id: preview?.id ?? null,
      expires_at: preview?.expiresAt.toISOString() ?? null,
      requires_additional_confirmation: requiresAdditionalConfirmation,
    };
  });
}

export async function createOrder(
  user: AuthUser,
  input: unknown,
  restrictions: Restrictions = {},
) {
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
    if (existing) {
      if (existing.sourceConfirmationId !== data.confirmationId)
        throw new ApiError(
          409,
          "Idempotency key belongs to a different confirmation.",
        );
      if (
        existing.totalPaise > HIGH_VALUE_THRESHOLD_PAISE &&
        !data.additionalConfirmed
      )
        throw new ApiError(
          409,
          "Additional explicit confirmation is required for orders over ₹2,000.",
        );
      return existing;
    }
    const confirmation = await tx.orderPreview.findFirst({
      where: { id: data.confirmationId, userId: user.id },
    });
    if (!confirmation) throw new ApiError(404, "Confirmation not found.");
    if (
      confirmation.consumedAt ||
      confirmation.invalidatedAt ||
      confirmation.expiresAt.getTime() <= Date.now()
    )
      throw new ApiError(
        409,
        "Confirmation expired, was used, or was invalidated. Preview again.",
      );
    if (
      confirmation.requiresAdditionalConfirmation &&
      !data.additionalConfirmed
    )
      throw new ApiError(
        409,
        "Additional explicit confirmation is required for orders over ₹2,000.",
      );
    // Keep the address/diet snapshot stable through quote verification and insert.
    await tx.$queryRaw`SELECT "userId" FROM "UserProfile" WHERE "userId"=${user.id} FOR SHARE`;
    // Prices and open status cannot change during the quote-to-order transaction.
    await tx.$queryRaw`SELECT d."id" FROM "Dish" d JOIN "CartItem" ci ON ci."dishId"=d."id" JOIN "Restaurant" r ON r."id"=d."restaurantId" WHERE ci."userId"=${user.id} FOR SHARE OF d,r`;
    const snapshot = confirmation.snapshot as { restrictions?: unknown };
    const originalRestrictions = restrictionsSchema.parse(
      snapshot.restrictions ?? {},
    );
    const quote = await cartView(user.id, tx, originalRestrictions);
    const current = await cartView(user.id, tx, restrictions);
    if (!current.checkoutReady)
      throw new ApiError(409, current.issues.join(" "));
    if (
      quote.version !== confirmation.cartVersion ||
      quote.quoteToken !== confirmation.quoteToken ||
      quote.totalPaise !== confirmation.totalPaise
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
    if (
      quote.totalPaise > HIGH_VALUE_THRESHOLD_PAISE &&
      !data.additionalConfirmed
    )
      throw new ApiError(
        409,
        "Additional explicit confirmation is required for orders over ₹2,000.",
      );
    if (quote.totalPaise > profile.budgetPaise)
      throw new ApiError(
        409,
        "Order exceeds your budget, including taxes and delivery.",
      );
    const policy = commercePolicy();
    const now = new Date();
    const consumed =
      await tx.$executeRaw`UPDATE "OrderPreview" SET "consumedAt"=clock_timestamp() WHERE "id"=${confirmation.id} AND "userId"=${user.id} AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL AND "expiresAt">clock_timestamp()`;
    if (consumed !== 1)
      throw new ApiError(409, "Confirmation is no longer valid.");
    const order = await tx.order.create({
      data: {
        userId: user.id,
        idempotencyKey: data.idempotencyKey,
        sourceConfirmationId: confirmation.id,
        restaurantId: quote.restaurantId,
        restaurantName: quote.restaurantName,
        restaurantCuisine: quote.restaurantCuisine,
        estimatedDeliveryAt:
          quote.etaMinutes === null
            ? null
            : new Date(now.getTime() + quote.etaMinutes * 60000),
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
        confirmation: {
          create: {
            additionalAcceptedAt:
              quote.totalPaise > HIGH_VALUE_THRESHOLD_PAISE ? now : null,
          },
        },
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
  restrictions: Restrictions = {},
): Promise<{ handled: false } | { handled: true; data: unknown }> {
  const [resource, resourceId, child] = path;
  if (resource === "cart") {
    if (path.length === 1 && method === "GET")
      return { handled: true, data: await cartView(user.id, db, restrictions) };
    if (path.length === 1 && method === "PATCH") {
      const data = deltaSchema.parse(input);
      return {
        handled: true,
        data: await mutateCart(
          user,
          data.dishId,
          data.delta,
          "delta",
          restrictions,
        ),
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
          data: await mutateCart(
            user,
            data.dishId,
            data.quantity,
            "delta",
            restrictions,
          ),
        };
      }
      if (path.length === 3 && method === "PUT") {
        const data = setSchema.parse(input);
        return {
          handled: true,
          data: await mutateCart(
            user,
            id.parse(child),
            data.quantity,
            "set",
            restrictions,
          ),
        };
      }
      if (path.length === 3 && method === "DELETE") {
        z.object({}).strict().parse(input);
        return {
          handled: true,
          data: await mutateCart(user, id.parse(child), 0, "set", restrictions),
        };
      }
    }
  }
  if (resource === "orders") {
    if (path.length === 3 && child === "tracking" && method === "GET")
      return { handled: true, data: await orderSnapshot(user.id, resourceId) };
    if (path.length === 2 && resourceId === "preview" && method === "POST") {
      z.strictObject({}).parse(input);
      return {
        handled: true,
        data: await createOrderPreview(user, restrictions),
      };
    }
    if (path.length === 1 && method === "POST")
      return {
        handled: true,
        data: await createOrder(user, input, restrictions),
      };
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
