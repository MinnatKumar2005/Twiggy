import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { db } from "@twiggy/database";
import {
  commerceOperation,
  createOrder,
  createOrderPreview,
} from "../../apps/server/src/commerce";
import { runSimulatorTick } from "../../apps/server/src/order-simulator";
import { orderHistory, orderSnapshot } from "../../apps/server/src/orders";
import { preferenceSummary, chooseUsual } from "../../apps/server/src/memory";
import { userOperation } from "../../apps/server/src/service";
import { adminOverview } from "../../apps/server/src/admin";
import { createApp } from "../../apps/server/src/mcp/app";
import { issueUserBearer } from "../../apps/server/src/mcp/tokens";
import { beginAgentTurn, runAgentTurn } from "../../apps/server/src/agent/run";
import type { AgentModel } from "../../apps/server/src/agent/model";
import type { AgentEvent } from "../../apps/server/src/agent/contracts";
import type { AuthUser } from "../../apps/server/src/auth";

const users: string[] = [];
let restaurantId: string;
let dishId: string;
let server: Server;
let base: string;
before(async () => {
  process.env.ORDER_SIMULATOR_ENABLED = "true";
  for (const key of [
    "ORDER_ACCEPT_SECONDS",
    "ORDER_PREPARE_SECONDS",
    "ORDER_DISPATCH_SECONDS",
    "ORDER_DELIVER_SECONDS",
  ])
    process.env[key] = "1";
  restaurantId = `EXPERIENCE-${randomUUID()}`;
  dishId = `EXP-DISH-${randomUUID()}`;
  await db.restaurant.create({
    data: {
      id: restaurantId,
      name: "Meghana's",
      cuisine: "Hyderabadi",
      city: "Bengaluru",
      image: "",
      tag: "Test fixture",
      rating: 4.5,
      deliveryMinutesMin: 20,
      deliveryMinutesMax: 30,
      lat: 12.97,
      lng: 77.59,
      isOpen: true,
    },
  });
  await db.dish.create({
    data: {
      id: dishId,
      restaurantId,
      name: "Paneer dum biryani",
      description: "",
      image: "",
      pricePaise: 15000,
      diet: "veg",
      vegType: "veg",
      allergens: ["peanut"],
      allergenInfoKnown: true,
      jainFriendly: false,
      spiceLevel: 2,
    },
  });
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.GENIE_MCP_URL = `${base}/mcp`;
});
after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.orderConfirmation.deleteMany({ where: { userId: { in: users } } });
  await db.orderStatusEvent.deleteMany({ where: { userId: { in: users } } });
  await db.orderItem.deleteMany({ where: { userId: { in: users } } });
  await db.order.deleteMany({ where: { userId: { in: users } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.dish.delete({ where: { id: dishId } });
  await db.restaurant.delete({ where: { id: restaurantId } });
  await db.$disconnect();
});
async function account(): Promise<AuthUser> {
  const user = await db.user.create({
    data: {
      email: `experience-${randomUUID()}@test.invalid`,
      passwordHash: "DISABLED",
      passwordLoginEnabled: false,
      profile: {
        create: {
          name: "Experience test",
          city: "Bengaluru",
          deliveryAddress: "Test delivery",
          latitude: 12.97,
          longitude: 77.59,
          diet: "veg",
          allergens: [],
          budgetPaise: 1000000,
        },
      },
      cart: { create: {} },
    },
    select: { id: true, email: true, role: true, profile: true },
  });
  users.push(user.id);
  return user;
}
async function placed(user: AuthUser, quantity = 2) {
  await commerceOperation(user, "POST", ["cart", "items"], {
    dishId,
    quantity,
  });
  const preview = await createOrderPreview(user);
  assert.ok(preview.preview_id);
  return createOrder(user, {
    confirmationId: preview.preview_id,
    idempotencyKey: randomUUID(),
    confirmed: true,
  });
}
async function deliver(order: Awaited<ReturnType<typeof placed>>) {
  for (let i = 1; i <= 4; i++)
    await runSimulatorTick(new Date(order.createdAt.getTime() + i * 2000));
}

test("tracking exposes actual snapshots, ETA, full lifecycle and owner isolation", async () => {
  const user = await account();
  const other = await account();
  const order = await placed(user);
  await db.restaurant.update({
    where: { id: restaurantId },
    data: { name: "Renamed restaurant" },
  });
  try {
    const first = await orderSnapshot(user.id, order.id);
    assert.equal(first.items[0].restaurantName, "Meghana's");
    assert.equal(first.items[0].items[0].quantity, 2);
    assert.equal(first.items[0].totalPaise, order.totalPaise);
    assert.ok(first.items[0].estimatedDeliveryAt);
    assert.equal(first.items[0].timeline[0].state, "current");
  } finally {
    await db.restaurant.update({
      where: { id: restaurantId },
      data: { name: "Meghana's" },
    });
  }
  await assert.rejects(() => orderSnapshot(other.id, order.id), /not found/i);
  assert.equal((await orderHistory(other.id)).total, 0);
  await deliver(order);
  const final = (await orderSnapshot(user.id, order.id)).items[0];
  assert.equal(final.status, "DELIVERED");
  assert.equal(final.remainingMinutes, 0);
  assert.equal(final.canCancel, false);
  assert.deepEqual(
    final.events.map((e) => e.status),
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
  );
});

test("history is paginated and cancellation is owner-only and recorded once", async () => {
  const user = await account();
  const other = await account();
  const order = await placed(user);
  await assert.rejects(
    () => commerceOperation(other, "POST", ["orders", order.id, "cancel"], {}),
    /not found/i,
  );
  await commerceOperation(user, "POST", ["orders", order.id, "cancel"], {
    reason: "Changed my mind",
  });
  await commerceOperation(user, "POST", ["orders", order.id, "cancel"], {});
  const tracking = (await orderSnapshot(user.id, order.id)).items[0];
  assert.equal(tracking.status, "CANCELLED");
  assert.equal(tracking.cancellationReason, "Changed my mind");
  assert.equal(tracking.timeline.at(-1)?.state, "skipped");
  assert.equal(
    tracking.events.filter((e) => e.status === "CANCELLED").length,
    1,
  );
  assert.equal((await preferenceSummary(user.id)).basedOnDeliveredOrders, 0);
  assert.equal(
    (
      await orderHistory(
        user.id,
        new URLSearchParams({ limit: "1", status: "CANCELLED" }),
      )
    ).total,
    1,
  );
  await assert.rejects(() =>
    orderHistory(user.id, new URLSearchParams({ userId: other.id })),
  );
});

test("favourites and fulfilled-order memory are isolated, evidence-based and compatible with current restrictions", async () => {
  const user = await account();
  const other = await account();
  for (let n = 0; n < 2; n++) await deliver(await placed(user));
  await userOperation(user, "POST", ["favourites"], { restaurantId });
  await assert.rejects(() =>
    userOperation(user, "POST", ["favourites"], {
      restaurantId,
      userId: other.id,
    }),
  );
  assert.equal(
    ((await userOperation(other, "GET", ["favourites"])) as unknown[]).length,
    0,
  );
  const summary = await preferenceSummary(user.id);
  assert.equal(summary.basedOnDeliveredOrders, 2);
  assert.equal(summary.usuals[0].timesOrdered, 2);
  assert.equal(summary.usuals[0].items[0].quantity, 2);
  assert.equal(summary.usuals[0].favourite, true);
  assert.equal(
    chooseUsual(summary, "Order my usual from Meghana's.")?.status,
    "FOUND",
  );
  await assert.rejects(
    () =>
      userOperation(user, "PUT", ["preferences"], {
        key: "derived:orders",
        value: { diet: "nonveg" },
      }),
    /managed by the server/,
  );
  await db.userProfile.update({
    where: { userId: user.id },
    data: { allergens: ["peanuts"], diet: "jain" },
  });
  const restricted = await preferenceSummary(user.id);
  assert.equal(
    chooseUsual(restricted, "Order my usual from Meghana's")?.status,
    "RESTRICTED",
  );
  assert.equal(restricted.usuals[0].compatible, false);
  assert.equal(
    (await db.userProfile.findUniqueOrThrow({ where: { userId: user.id } }))
      .diet,
    "jain",
  );
});

test("Genie uses remembered actual dish IDs through real MCP, then rejects a now-unsafe usual", async () => {
  let user = await account();
  await deliver(await placed(user));
  let step = 0;
  let sawMemory = false;
  const model: AgentModel = {
    understand: async () => ({}),
    async *stream(_history, tools, instruction) {
      assert.equal(tools.length, 8);
      sawMemory ||=
        instruction.includes('"status":"FOUND"') &&
        instruction.includes(dishId);
      const calls = [
        {
          name: "search_restaurants",
          args: { query: "Meghana", city: "Bengaluru", is_open: true },
        },
        { name: "get_menu", args: { restaurant_id: restaurantId } },
        {
          name: "add_to_cart",
          args: { dish_id: dishId, operation: "set", quantity: 2 },
        },
        { name: "preview_order", args: {} },
      ];
      yield step < calls.length
        ? [{ functionCall: calls[step++] }]
        : [
            {
              text: "Your usual is in the cart. Please confirm the fresh total before ordering.",
            },
          ];
    },
  };
  const turn = await beginAgentTurn(user, {
    message: "Order my usual from Meghana's.",
  });
  const events: AgentEvent[] = [];
  await runAgentTurn(
    user,
    turn,
    model,
    (e) => events.push(e),
    AbortSignal.timeout(45000),
  );
  assert.ok(sawMemory);
  assert.equal(events.at(-1)?.type, "done");
  assert.equal(
    (await db.cartItem.findFirstOrThrow({ where: { userId: user.id } }))
      .quantity,
    2,
  );
  assert.equal(await db.order.count({ where: { userId: user.id } }), 1);
  await commerceOperation(user, "DELETE", ["cart"], {});
  await db.userProfile.update({
    where: { userId: user.id },
    data: { allergens: ["peanuts"] },
  });
  user = await db.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { id: true, email: true, role: true, profile: true },
  });
  let attempted = false;
  const unsafe: AgentModel = {
    understand: async () => ({}),
    async *stream(_h, _t, instruction) {
      assert.ok(instruction.includes('"status":"RESTRICTED"'));
      if (!attempted) {
        attempted = true;
        yield [
          {
            functionCall: {
              name: "add_to_cart",
              args: { dish_id: dishId, quantity: 2 },
            },
          },
        ];
      } else
        yield [
          {
            text: "Your current allergy blocks the usual. Would you like a peanut-free alternative?",
          },
        ];
    },
  };
  const next = await beginAgentTurn(user, {
    conversationId: turn.conversation.id,
    message: "Order my usual from Meghana's.",
  });
  const blocked: AgentEvent[] = [];
  await runAgentTurn(
    user,
    next,
    unsafe,
    (e) => blocked.push(e),
    AbortSignal.timeout(45000),
  );
  assert.ok(blocked.some((e) => e.type === "tool_end" && !e.success));
  assert.equal(await db.cartItem.count({ where: { userId: user.id } }), 0);
});

test("admin authorization is rechecked in the database and reports include real gateway logs and imports", async () => {
  const user = await account();
  await assert.rejects(
    () => adminOverview({ ...user, role: "ADMIN" }),
    /Administrator/,
  );
  await db.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
  const token = await issueUserBearer(user.id, {});
  const client = new Client({ name: "external-admin-test", version: "1.0.0" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    await client.callTool({ name: "view_cart", arguments: {} });
  } finally {
    await client.close();
  }
  const data = await adminOverview(user);
  assert.ok(data.users >= users.length);
  assert.ok(data.totalRestaurants >= 120);
  assert.ok(data.dishes >= 3000);
  assert.ok(data.deliveredOrders > 0);
  assert.ok(data.cancelledOrders > 0);
  assert.ok(data.simulatedRevenuePaise > 0);
  assert.ok(data.popularDishes.some((d) => d.dishId === dishId));
  assert.ok(data.popularCuisines.some((c) => c.cuisine === "Hyderabadi"));
  assert.ok(
    data.mcpLogs.some(
      (log) =>
        log.userId === user.id &&
        log.toolName === "view_cart" &&
        log.status === "SUCCEEDED",
    ),
  );
  assert.ok(
    data.importReports.some(
      (report) =>
        report.status === "SUCCEEDED" &&
        (report.report as { imported?: { dishes: number } }).imported
          ?.dishes === 3000,
    ),
  );
  assert.equal(JSON.stringify(data.mcpLogs).includes(token), false);
  await db.user.update({ where: { id: user.id }, data: { role: "USER" } });
  await assert.rejects(
    () => adminOverview({ ...user, role: "ADMIN" }),
    /Administrator/,
  );
});
