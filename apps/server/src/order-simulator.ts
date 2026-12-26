import { db } from "@twiggy/database";
import { commercePolicy } from "./commerce-policy";
import { rebuildOrderMemory } from "./memory";
const next = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
} as const;
export async function runSimulatorTick(
  now = new Date(),
  options: { orderId?: string } = {},
) {
  const policy = commercePolicy();
  if (!policy.simulatorEnabled) return { enabled: false, advanced: 0 };
  const due = await db.order.findMany({
    where: {
      ...(options.orderId ? { id: options.orderId } : {}),
      simulated: true,
      nextTransitionAt: { lte: now },
      status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
    },
    include: {
      items: { include: { dish: { include: { restaurant: true } } } },
    },
    orderBy: { nextTransitionAt: "asc" },
    take: 100,
  });
  let advanced = 0;
  for (const order of due) {
    const status = next[order.status as keyof typeof next];
    if (!status) continue;
    const closed =
      order.status === "PLACED" &&
      order.items.some(
        (i) => !i.dish.restaurant.isOpen || !i.dish.restaurant.active,
      );
    const target = closed ? "CANCELLED" : status;
    const changed = await db.$transaction(async (tx) => {
      const update = await tx.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
          simulated: true,
          nextTransitionAt: { lte: now },
        },
        data: {
          status: target,
          statusUpdatedAt: now,
          nextTransitionAt:
            target === "DELIVERED" || target === "CANCELLED"
              ? null
              : new Date(now.getTime() + policy.stageSeconds[target] * 1000),
          cancellationReason: closed
            ? "Restaurant closed before acceptance"
            : undefined,
        },
      });
      if (!update.count) return 0;
      await tx.orderStatusEvent.create({
        data: {
          orderId: order.id,
          userId: order.userId,
          status: target,
          source: "SIMULATOR",
          createdAt: now,
        },
      });
      if (target === "DELIVERED") await rebuildOrderMemory(order.userId, tx);
      return 1;
    });
    advanced += changed;
  }
  return { enabled: true, advanced };
}
