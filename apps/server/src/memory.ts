import { db, Prisma } from "@twiggy/database";
import { dietaryIssue } from "./safety";
import { restrictionIssue, type Restrictions } from "./restrictions";
import { ApiError } from "./errors";

interface Usual {
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  timesOrdered: number;
  lastOrderedAt: string;
  items: { dishId: string; name: string; quantity: number }[];
}
const KEY = "derived:orders";
export async function rebuildOrderMemory(
  userId: string,
  client: Prisma.TransactionClient = db,
) {
  const orders = await client.order.findMany({
    where: { userId, status: "DELIVERED" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
    include: {
      items: { include: { dish: { include: { restaurant: true } } } },
    },
  });
  const groups = new Map<string, Usual>();
  for (const order of orders) {
    const restaurant = order.items[0]?.dish.restaurant;
    const restaurantId = order.restaurantId ?? restaurant?.id;
    if (!restaurantId || !order.items.length) continue;
    const items = order.items
      .map((i) => ({ dishId: i.dishId, name: i.name, quantity: i.quantity }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId));
    const signature = `${restaurantId}:${items.map((i) => `${i.dishId}:${i.quantity}`).join("|")}`;
    const existing = groups.get(signature);
    if (existing) existing.timesOrdered++;
    else
      groups.set(signature, {
        restaurantId,
        restaurantName:
          order.restaurantName ?? restaurant?.name ?? "Restaurant",
        cuisine: order.restaurantCuisine ?? restaurant?.cuisine ?? "",
        items,
        timesOrdered: 1,
        lastOrderedAt: order.createdAt.toISOString(),
      });
  }
  const ranked = [...groups.values()].sort(
    (a, b) =>
      b.timesOrdered - a.timesOrdered ||
      b.lastOrderedAt.localeCompare(a.lastOrderedAt),
  );
  const seen = new Set<string>();
  const usuals = ranked
    .filter(
      (item) => !seen.has(item.restaurantId) && !!seen.add(item.restaurantId),
    )
    .slice(0, 20);
  const value = {
    basedOnDeliveredOrders: orders.length,
    historyLimit: 200,
    usuals,
  };
  await client.userPreferenceMemory.upsert({
    where: { userId_key: { userId, key: KEY } },
    create: {
      userId,
      key: KEY,
      value: value as unknown as Prisma.InputJsonValue,
    },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });
  return value;
}

export async function preferenceSummary(
  userId: string,
  restrictions: Restrictions = {},
) {
  const profile = await db.userProfile.findUnique({ where: { userId } });
  if (!profile) throw new ApiError(404, "Profile not found.");
  // Always derive from actual fulfilled orders; client-writable preference JSON
  // is never trusted as evidence of an order or as a safety policy.
  const memory = await rebuildOrderMemory(userId);
  const favourites = await db.favouriteRestaurant.findMany({
    where: { userId },
    include: {
      restaurant: {
        select: {
          id: true,
          name: true,
          cuisine: true,
          city: true,
          active: true,
          isOpen: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  const ids = memory.usuals.flatMap((u) => u.items.map((i) => i.dishId));
  const dishes = await db.dish.findMany({
    where: { id: { in: ids } },
    include: { restaurant: true },
  });
  const byId = new Map(dishes.map((d) => [d.id, d]));
  const usuals = memory.usuals.map((usual) => {
    const items = usual.items.map((item) => {
      const d = byId.get(item.dishId);
      const issues: string[] = [];
      if (!d || !d.available || !d.restaurant.active)
        issues.push("Dish is currently unavailable.");
      if (d) {
        if (!d.restaurant.isOpen)
          issues.push("Restaurant is currently closed.");
        if (
          profile.city &&
          d.restaurant.city.toLowerCase() !== profile.city.toLowerCase()
        )
          issues.push("Restaurant is outside your delivery city.");
        const safety = dietaryIssue(d, profile);
        if (safety) issues.push(safety);
        const active = restrictionIssue(d, restrictions);
        if (active && !issues.includes(active)) issues.push(active);
      }
      return {
        ...item,
        name: d?.name ?? item.name,
        currentPricePaise: d?.pricePaise ?? null,
        compatible: issues.length === 0,
        issues,
      };
    });
    return {
      ...usual,
      items,
      compatible: items.every((i) => i.compatible),
      favourite: favourites.some((f) => f.restaurantId === usual.restaurantId),
    };
  });
  return {
    ...memory,
    usuals,
    favourites: favourites.map((f) => ({
      ...f.restaurant,
      savedAt: f.createdAt.toISOString(),
    })),
  };
}

const normalise = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^a-z0-9]/g, "");
export function chooseUsual(
  summary: Awaited<ReturnType<typeof preferenceSummary>>,
  message: string,
) {
  if (!/\b(?:usual|regular|same as (?:last time|before))\b/i.test(message))
    return null;
  const requested = /\b(?:from|at)\s+(.+?)[.!?]?$/i.exec(message)?.[1];
  let candidates = summary.usuals;
  if (requested) {
    const name = normalise(requested);
    candidates = candidates.filter(
      (u) =>
        normalise(u.restaurantName).includes(name) ||
        name.includes(normalise(u.restaurantName)),
    );
  } else {
    const preferred = candidates.filter((u) => u.favourite);
    if (preferred.length) candidates = preferred;
  }
  if (!candidates.length)
    return {
      status: "NOT_FOUND" as const,
      requestedRestaurant: requested ?? null,
      message:
        "No delivered-order history matches this request. Ask for their preferred dish; never invent a usual.",
    };
  const first = candidates[0];
  if (
    candidates.length > 1 &&
    first.timesOrdered === candidates[1].timesOrdered
  )
    return {
      status: "AMBIGUOUS" as const,
      choices: candidates.map((c) => ({
        restaurantId: c.restaurantId,
        restaurantName: c.restaurantName,
      })),
    };
  return {
    status: first.compatible ? ("FOUND" as const) : ("RESTRICTED" as const),
    usual: first,
  };
}
