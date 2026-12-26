import { db } from "@twiggy/database";
import type { AuthUser } from "./auth";
import { ApiError } from "./errors";

export async function assertAdmin(user: AuthUser) {
  // Re-read the database role, so revocation takes effect on every refresh.
  if (
    (
      await db.user.findUnique({
        where: { id: user.id },
        select: { role: true },
      })
    )?.role !== "ADMIN"
  )
    throw new ApiError(403, "Administrator access is required.");
}

export async function adminOverview(user: AuthUser) {
  await assertAdmin(user);
  const [
    users,
    orders,
    totalRestaurants,
    restaurants,
    dishes,
    availableDishes,
    orderValue,
    revenue,
    statuses,
    recentOrders,
    importReports,
    mcpLogs,
    popularDishes,
    popularCuisines,
  ] = await Promise.all([
    db.user.count(),
    db.order.count(),
    db.restaurant.count(),
    db.restaurant.count({ where: { active: true } }),
    db.dish.count(),
    db.dish.count({ where: { available: true, restaurant: { active: true } } }),
    db.order.aggregate({
      where: { status: { not: "CANCELLED" } },
      _sum: { totalPaise: true },
    }),
    db.order.aggregate({
      where: { simulated: true, status: "DELIVERED" },
      _sum: { totalPaise: true },
    }),
    db.order.groupBy({ by: ["status"], _count: { _all: true } }),
    db.order.findMany({
      take: 20,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        status: true,
        restaurantName: true,
        restaurantCuisine: true,
        totalPaise: true,
        simulated: true,
        createdAt: true,
        items: { select: { name: true, quantity: true } },
      },
    }),
    db.datasetImportReport.findMany({
      take: 20,
      orderBy: { startedAt: "desc" },
    }),
    db.mcpExecutionLog.findMany({
      take: 100,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        userId: true,
        toolName: true,
        status: true,
        durationMs: true,
        errorCode: true,
        createdAt: true,
      },
    }),
    db.$queryRaw<
      { dishId: string; name: string; quantity: number; orders: number }[]
    >`SELECT d.id AS "dishId", d.name, SUM(oi.quantity)::int AS quantity, COUNT(DISTINCT o.id)::int AS orders FROM "OrderItem" oi JOIN "Order" o ON o.id=oi."orderId" JOIN "Dish" d ON d.id=oi."dishId" WHERE o.status='DELIVERED' GROUP BY d.id,d.name ORDER BY quantity DESC,d.id LIMIT 10`,
    db.$queryRaw<
      { cuisine: string; orders: number }[]
    >`SELECT COALESCE(o."restaurantCuisine",'Historical cuisine') AS cuisine, COUNT(*)::int AS orders FROM "Order" o WHERE o.status='DELIVERED' GROUP BY o."restaurantCuisine" ORDER BY orders DESC,cuisine LIMIT 10`,
  ]);
  const counts = Object.fromEntries(
    statuses.map((s) => [s.status, s._count._all]),
  );
  return {
    users,
    orders,
    restaurants,
    totalRestaurants,
    dishes,
    availableDishes,
    activeOrders: [
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
    ].reduce((n, s) => n + (counts[s] ?? 0), 0),
    deliveredOrders: counts.DELIVERED ?? 0,
    cancelledOrders: counts.CANCELLED ?? 0,
    orderValuePaise: orderValue._sum.totalPaise ?? 0,
    simulatedRevenuePaise: revenue._sum.totalPaise ?? 0,
    statuses: statuses.map((s) => ({ status: s.status, count: s._count._all })),
    recentOrders,
    importReports,
    mcpLogs,
    popularDishes,
    popularCuisines,
  };
}
