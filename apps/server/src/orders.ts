import { db, type Prisma } from "@twiggy/database";
import { z } from "zod";
import { ApiError } from "./errors";
export const orderStages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;
const include = {
  items: true,
  events: { orderBy: { createdAt: "asc" as const } },
};
type TrackingOrder = Prisma.OrderGetPayload<{ include: typeof include }>;
export function trackingDto(order: TrackingOrder, now = new Date()) {
  const terminal = ["DELIVERED", "CANCELLED"].includes(order.status);
  const estimatedDeliveryAt =
    order.estimatedDeliveryAt ??
    (order.etaMinutes === null
      ? null
      : new Date(order.createdAt.getTime() + order.etaMinutes * 60000));
  const currentIndex = orderStages.indexOf(
    order.status as (typeof orderStages)[number],
  );
  const reached = new Set(order.events.map((e) => e.status));
  return {
    id: order.id,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurantName ?? "Historical restaurant",
    restaurantCuisine: order.restaurantCuisine,
    status: order.status,
    createdAt: order.createdAt.toISOString(),
    statusUpdatedAt: order.statusUpdatedAt.toISOString(),
    simulated: order.simulated,
    city: order.city,
    deliveryAddress: order.deliveryAddress,
    totalPaise: order.totalPaise,
    subtotalPaise: order.subtotalPaise,
    taxPaise: order.taxPaise,
    deliveryFeePaise: order.deliveryFeePaise,
    etaMinutes: order.etaMinutes,
    estimatedDeliveryAt: estimatedDeliveryAt?.toISOString() ?? null,
    remainingMinutes: terminal
      ? 0
      : estimatedDeliveryAt
        ? Math.max(
            0,
            Math.ceil((estimatedDeliveryAt.getTime() - now.getTime()) / 60000),
          )
        : null,
    etaOverdue:
      !terminal &&
      !!estimatedDeliveryAt &&
      estimatedDeliveryAt.getTime() < now.getTime(),
    cancellationReason: order.cancellationReason,
    canCancel: ["PLACED", "ACCEPTED"].includes(order.status),
    items: order.items.map((i) => ({
      id: i.id,
      dishId: i.dishId,
      name: i.name,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
      lineTotalPaise: i.quantity * i.unitPricePaise,
    })),
    events: order.events.map((e) => ({
      id: e.id,
      status: e.status,
      source: e.source,
      createdAt: e.createdAt.toISOString(),
    })),
    timeline: orderStages.map((status, index) => ({
      status,
      state:
        order.status === "CANCELLED"
          ? reached.has(status)
            ? "completed"
            : "skipped"
          : index < currentIndex
            ? "completed"
            : index === currentIndex
              ? "current"
              : "pending",
      at:
        order.events
          .find((e) => e.status === status)
          ?.createdAt.toISOString() ?? null,
    })),
  };
}
const historySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  status: z
    .enum([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ])
    .optional(),
});
export async function orderHistory(
  userId: string,
  params = new URLSearchParams(),
) {
  if (new Set(params.keys()).size !== [...params.keys()].length)
    throw new ApiError(400, "Duplicate parameters are not allowed.");
  const f = historySchema.parse(Object.fromEntries(params));
  const where = { userId, ...(f.status ? { status: f.status } : {}) };
  const [items, total] = await db.$transaction([
    db.order.findMany({
      where,
      include,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: f.limit,
      skip: f.offset,
    }),
    db.order.count({ where }),
  ]);
  return {
    items: items.map((o) => trackingDto(o)),
    total,
    limit: f.limit,
    offset: f.offset,
  };
}
export async function orderSnapshot(userId: string, orderId?: string) {
  if (orderId) {
    const order = await db.order.findFirst({
      where: { id: orderId, userId },
      include,
    });
    if (!order) throw new ApiError(404, "Order not found.");
    return { items: [trackingDto(order)], total: 1 };
  }
  const data = await orderHistory(
    userId,
    new URLSearchParams({ limit: "100" }),
  );
  const active = await db.order.findMany({
    where: {
      userId,
      status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
    },
    include,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const records = new Map(data.items.map((o) => [o.id, o]));
  active.forEach((o) => records.set(o.id, trackingDto(o)));
  return {
    items: [...records.values()].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    total: data.total,
  };
}
