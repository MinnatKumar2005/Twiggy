// Only the language model is scripted in deterministic tests. Every MCP request,
// authentication check, tool execution and database mutation is real.
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { Content, Part, FunctionDeclaration } from "@google/genai";
import { db } from "@twiggy/database";
import { createApp } from "../../apps/server/src/mcp/app";
import { beginAgentTurn, runAgentTurn } from "../../apps/server/src/agent/run";
import {
  geminiModel,
  type AgentModel,
} from "../../apps/server/src/agent/model";
import type { AgentEvent } from "../../apps/server/src/agent/contracts";
import type { Restrictions } from "../../apps/server/src/restrictions";
import type { AuthUser } from "../../apps/server/src/auth";

let http: Server;
const users: string[] = [];
before(async () => {
  http = createApp().listen(0, "127.0.0.1");
  await once(http, "listening");
  process.env.GENIE_MCP_URL = `http://127.0.0.1:${(http.address() as { port: number }).port}/mcp`;
});
after(async () => {
  http.closeAllConnections();
  await new Promise<void>((resolve) => http.close(() => resolve()));
  await db.orderConfirmation.deleteMany({ where: { userId: { in: users } } });
  await db.orderStatusEvent.deleteMany({ where: { userId: { in: users } } });
  await db.orderItem.deleteMany({ where: { userId: { in: users } } });
  await db.order.deleteMany({ where: { userId: { in: users } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});
async function account(restaurantId?: string): Promise<AuthUser> {
  const restaurant = await db.restaurant.findFirstOrThrow({
    where: {
      active: true,
      isOpen: true,
      ...(restaurantId ? { id: restaurantId } : { city: "Bengaluru" }),
    },
  });
  const user = await db.user.create({
    data: {
      email: `agent-${crypto.randomUUID()}@test.invalid`,
      passwordHash: "DISABLED",
      passwordLoginEnabled: false,
      profile: {
        create: {
          name: "Agent test",
          diet: "veg",
          city: restaurant.city,
          deliveryAddress: "Test delivery",
          latitude: restaurant.lat,
          longitude: restaurant.lng,
          budgetPaise: 100000,
        },
      },
      cart: { create: {} },
    },
    select: { id: true, email: true, role: true, profile: true },
  });
  users.push(user.id);
  return user;
}
class ScriptedModel implements AgentModel {
  seenContext = "";
  index = 0;
  constructor(
    readonly restrictions: Restrictions,
    readonly steps: Part[][],
  ) {}
  async understand(context: string) {
    this.seenContext = context;
    return this.restrictions;
  }
  async *stream(_contents: Content[], tools: FunctionDeclaration[]) {
    assert.equal(tools.length, 8);
    yield this.steps[this.index++] ?? [{ text: "Done." }];
  }
}
const call = (name: string, args: Record<string, unknown>): Part[] => [
  { functionCall: { name, args } },
];
async function run(
  user: AuthUser,
  model: AgentModel,
  message: string,
  conversationId?: string,
  approval?: { previewId: string },
) {
  const events: AgentEvent[] = [];
  const turn = await beginAgentTurn(user, {
    message,
    conversationId,
    approval,
  });
  await runAgentTurn(
    user,
    turn,
    model,
    (e) => events.push(e),
    AbortSignal.timeout(45000),
  );
  return { events, id: turn.conversation.id };
}
test("real MCP agent discovers menus, sets quantities, swaps dishes and retains context over turns", async () => {
  const user = await account();
  const dishes = await db.dish.findMany({
    where: {
      available: true,
      vegType: "veg",
      restaurant: { active: true, isOpen: true, city: "Bengaluru" },
    },
    orderBy: { spiceLevel: "desc" },
    include: { restaurant: true },
  });
  const old = dishes.find((d) =>
    dishes.some(
      (other) =>
        other.restaurantId === d.restaurantId &&
        other.spiceLevel < d.spiceLevel,
    ),
  )!;
  const mild = dishes.find(
    (d) => d.restaurantId === old.restaurantId && d.spiceLevel < old.spiceLevel,
  )!;
  const first = new ScriptedModel({ diet: "veg", budgetPaise: 100000 }, [
    call("search_restaurants", { city: "Bengaluru", is_open: true }),
    call("get_menu", { restaurant_id: old.restaurantId }),
    call("add_to_cart", { dish_id: old.id, quantity: 1 }),
    [{ text: "Added your selected vegetarian dish." }],
  ]);
  const a = await run(user, first, "Add a vegetarian meal under 1000 rupees");
  assert.equal(a.events.at(-1)?.type, "done", JSON.stringify(a.events.at(-1)));
  const second = new ScriptedModel(first.restrictions, [
    call("add_to_cart", { dish_id: old.id, quantity: 2, operation: "set" }),
    [{ text: "Made it two." }],
  ]);
  await run(user, second, "Make it two", a.id);
  assert.match(second.seenContext, /activeRestrictions/);
  assert.match(second.seenContext, /vegetarian/);
  assert.equal(
    (
      await db.cartItem.findFirstOrThrow({
        where: { userId: user.id, dishId: old.id },
      })
    ).quantity,
    2,
  );
  const third = new ScriptedModel(
    { ...first.restrictions, maxSpiceLevel: mild.spiceLevel },
    [
      call("get_menu", { restaurant_id: old.restaurantId }),
      call("add_to_cart", { dish_id: old.id, operation: "remove" }),
      call("add_to_cart", { dish_id: mild.id, quantity: 2 }),
      [{ text: "Swapped for a milder option, keeping two portions." }],
    ],
  );
  const c = await run(user, third, "Swap it for something less spicy", a.id);
  assert.equal(c.events.at(-1)?.type, "done");
  assert.equal(
    await db.cartItem.count({ where: { userId: user.id, dishId: old.id } }),
    0,
  );
  assert.equal(
    (
      await db.cartItem.findFirstOrThrow({
        where: { userId: user.id, dishId: mild.id },
      })
    ).quantity,
    2,
  );
  assert.ok(
    (await db.toolExecutionLog.count({
      where: { userId: user.id, status: "SUCCEEDED" },
    })) >= 9,
  );
  assert.equal(
    await db.bearerToken.count({ where: { userId: user.id, revokedAt: null } }),
    0,
  );
});
test("backend rejects a model's allergy/spice violation and never streams thought parts", async () => {
  const user = await account();
  const d = await db.dish.findFirstOrThrow({
    where: {
      available: true,
      vegType: "veg",
      spiceLevel: { gt: 1 },
      restaurant: { active: true, isOpen: true },
    },
  });
  const model = new ScriptedModel(
    { maxSpiceLevel: 0, diet: "veg", allergens: d.allergens },
    [
      call("add_to_cart", { dish_id: d.id }),
      [
        { thought: true, text: "PRIVATE_MODEL_THOUGHT" },
        { text: "That dish does not meet your restrictions." },
      ],
    ],
  );
  const result = await run(user, model, "Add something mild, please");
  assert.equal(await db.cartItem.count({ where: { userId: user.id } }), 0);
  assert.ok(result.events.some((e) => e.type === "tool_end" && !e.success));
  assert.equal(
    JSON.stringify(result.events).includes("PRIVATE_MODEL_THOUGHT"),
    false,
  );
  const saved = await db.message.findMany({
    where: { conversationId: result.id },
  });
  assert.equal(JSON.stringify(saved).includes("PRIVATE_MODEL_THOUGHT"), false);
});
test("owner isolation and per-user turn lease reject forged conversations and concurrent turns", async () => {
  const a = await account();
  const b = await account();
  const turn = await beginAgentTurn(a, { message: "Hello" });
  await assert.rejects(
    () => beginAgentTurn(a, { message: "Concurrent" }),
    /previous request/,
  );
  await assert.rejects(
    () =>
      beginAgentTurn(b, {
        conversationId: turn.conversation.id,
        message: "Read someone else's chat",
      }),
    /not found/,
  );
  await runAgentTurn(
    a,
    turn,
    new ScriptedModel({}, [[{ text: "What would you like to eat?" }]]),
    () => {},
    AbortSignal.timeout(30000),
  );
  assert.equal(
    (
      await db.conversation.findUniqueOrThrow({
        where: { id: turn.conversation.id },
      })
    ).activeTurnId,
    null,
  );
});
test("purchase calls require explicit preview approval, then use the real MCP place_order", async () => {
  const user = await account();
  const d = await db.dish.findFirstOrThrow({
    where: {
      available: true,
      vegType: "veg",
      pricePaise: { lt: 30000 },
      restaurant: { active: true, isOpen: true, city: "Bengaluru" },
    },
    include: { restaurant: true },
  });
  await db.userProfile.update({
    where: { userId: user.id },
    data: { latitude: d.restaurant.lat, longitude: d.restaurant.lng },
  });
  const model = new ScriptedModel({}, [
    call("add_to_cart", { dish_id: d.id }),
    call("preview_order", {}),
    [{ text: "Please confirm the checkout preview." }],
  ]);
  const result = await run(user, model, "Add this meal and show checkout");
  const preview = result.events.find((e) => e.type === "preview");
  assert.ok(preview && preview.type === "preview");
  const attempted = new ScriptedModel({}, [
    call("place_order", {
      preview_id: preview.preview.id,
      idempotency_key: crypto.randomUUID(),
      confirmed: true,
    }),
    [{ text: "Please click Confirm order." }],
  ]);
  await run(user, attempted, "Just looking", result.id);
  assert.equal(await db.order.count({ where: { userId: user.id } }), 0);
  // Refresh the real preview after the non-confirming turn invalidated consent.
  const refreshed = await run(
    user,
    new ScriptedModel({}, [
      call("preview_order", {}),
      [{ text: "Review your total." }],
    ]),
    "Preview my order",
    result.id,
  );
  const p = refreshed.events.find((e) => e.type === "preview");
  assert.ok(p && p.type === "preview");
  const approved = await run(
    user,
    new ScriptedModel({}, [
      call("place_order", {
        preview_id: p.preview.id,
        idempotency_key: crypto.randomUUID(),
        confirmed: true,
      }),
      [{ text: "Your order is placed." }],
    ]),
    "I confirm this order",
    result.id,
    { previewId: p.preview.id },
  );
  assert.equal(
    approved.events.at(-1)?.type,
    "done",
    JSON.stringify(approved.events.at(-1)),
  );
  assert.equal(await db.order.count({ where: { userId: user.id } }), 1,JSON.stringify(approved.events.filter(e=>e.type==="tool_end").map(e=>({name:e.name,success:e.success,error:e.result.error}))));
});
test("provider errors release the turn lease and revoke its MCP credential", async () => {
  const user = await account();
  const model: AgentModel = {
    understand: async () => {
      throw new Error("Provider unavailable SECRET_TEST_KEY");
    },
    async *stream() {
      yield [{ text: "unused" }];
    },
  };
  const result = await run(user, model, "Hello");
  assert.equal(result.events.at(-1)?.type, "error");
  assert.equal(
    JSON.stringify(result.events).includes("SECRET_TEST_KEY"),
    false,
  );
  assert.equal(
    await db.bearerToken.count({ where: { userId: user.id, revokedAt: null } }),
    0,
  );
  assert.equal(
    (await db.conversation.findUniqueOrThrow({ where: { id: result.id } }))
      .activeTurnId,
    null,
  );
});

test("a dessert follow-up retains prior preferences and uses the same restaurant's actual menu", async () => {
  const dessert = await db.dish.findFirstOrThrow({
    where: {
      name: { contains: "Rasmalai", mode: "insensitive" },
      available: true,
      vegType: "veg",
      restaurant: { active: true, isOpen: true },
    },
    include: { restaurant: true },
  });
  const user = await account(dessert.restaurantId);
  const base = await db.dish.findFirstOrThrow({
    where: {
      restaurantId: dessert.restaurantId,
      id: { not: dessert.id },
      available: true,
      vegType: "veg",
    },
  });
  const restrictions = {
    diet: "veg" as const,
    budgetPaise: 100000,
    cuisine: dessert.restaurant.cuisine,
    maxSpiceLevel: Math.max(base.spiceLevel, dessert.spiceLevel),
  };
  const first = await run(
    user,
    new ScriptedModel(restrictions, [
      call("get_menu", { restaurant_id: base.restaurantId }),
      call("add_to_cart", { dish_id: base.id }),
      [{ text: "Added your selected dish." }],
    ]),
    "Add the dish we selected",
  );
  const followup = new ScriptedModel({}, [
    call("get_menu", { restaurant_id: dessert.restaurantId }),
    call("add_to_cart", { dish_id: dessert.id }),
    [{ text: "Added a dessert from the same restaurant." }],
  ]);
  const result = await run(user, followup, "Add a dessert", first.id);
  assert.equal(result.events.at(-1)?.type, "done");
  const cart = await db.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true },
  });
  assert.equal(cart.length, 2);
  assert.ok(
    cart.every((item) => item.dish.restaurantId === dessert.restaurantId),
  );
  const state = (
    await db.conversation.findUniqueOrThrow({ where: { id: first.id } })
  ).agentState as { restrictions: Restrictions };
  assert.equal(state.restrictions.budgetPaise, 100000);
  assert.equal(state.restrictions.diet, "veg");
});

test("model-requested cancellation without a user cancellation request is blocked before MCP execution", async () => {
  const user = await account();
  const result = await run(
    user,
    new ScriptedModel({}, [
      call("cancel_order", { order_id: "an-invented-order" }),
      [{ text: "Would you like to cancel an order?" }],
    ]),
    "Show my order status",
  );
  assert.equal(result.events.at(-1)?.type, "done");
  assert.equal(
    result.events.some(
      (e) => e.type === "tool_start" && e.name === "cancel_order",
    ),
    false,
  );
  assert.equal(
    await db.toolExecutionLog.count({
      where: { userId: user.id, toolName: "cancel_order" },
    }),
    0,
  );
});
test(
  "live Gemini discovers real food through MCP",
  { skip: !process.env.GEMINI_API_KEY },
  async () => {
    const user = await account();
    const result = await run(
      user,
      geminiModel(),
      "Find vegetarian food under 300 rupees in Bengaluru. Search and retrieve a real menu; do not add anything yet.",
    );
    assert.equal(
      result.events.at(-1)?.type,
      "done",
      JSON.stringify(result.events.at(-1)),
    );
    assert.ok(
      result.events.some(
        (e) => e.type === "tool_end" && e.name === "get_menu" && e.success,
      ),
    );
    assert.equal(await db.cartItem.count({ where: { userId: user.id } }), 0);
  },
);

test("literal yes places the exact saved preview even when a provider refuses to call tools", async () => {
  const user = await account();
  const d = await db.dish.findFirstOrThrow({
    where: {
      available: true,
      vegType: "veg",
      allergenInfoKnown: true,
      restaurant: { active: true, isOpen: true, city: "Bengaluru" },
    },
    include: { restaurant: true },
  });
  await db.userProfile.update({
    where: { userId: user.id },
    data: { latitude: d.restaurant.lat, longitude: d.restaurant.lng },
  });
  const fresh = await db.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { id: true, email: true, role: true, profile: true },
  });
  const prepared = await run(
    fresh,
    new ScriptedModel({}, [
      call("add_to_cart", { dish_id: d.id, quantity: 1 }),
      call("preview_order", {}),
      [{ text: "Please confirm your preview." }],
    ]),
    "Add this dish and preview my cart",
  );
  assert.ok(prepared.events.some((e) => e.type === "preview"));
  const unavailable: AgentModel = {
    understand: async () => {
      throw new Error("Provider must not be consulted for explicit approval");
    },
    async *stream() {
      throw new Error("Provider must not be consulted for explicit approval");
      yield [];
    },
  };
  const completed = await run(fresh, unavailable, "yes", prepared.id);
  assert.equal(completed.events.at(-1)?.type, "done");
  assert.equal(await db.order.count({ where: { userId: user.id } }), 1);
  assert.ok(
    completed.events.some(
      (e) => e.type === "tool_end" && e.name === "place_order" && e.success,
    ),
  );
});
test("empty-cart make it two asks exactly one question without calling the provider", async () => {
  const user = await account();
  const unavailable: AgentModel = {
    understand: async () => {
      throw new Error("not needed");
    },
    async *stream() {
      throw new Error("not needed");
      yield [];
    },
  };
  const result = await run(user, unavailable, "Make it two");
  const response = result.events
    .filter(
      (e): e is Extract<AgentEvent, { type: "text" }> => e.type === "text",
    )
    .map((e) => e.delta)
    .join("");
  assert.equal((response.match(/\?/g) ?? []).length, 1);
  assert.equal(await db.order.count({ where: { userId: user.id } }), 0);
});


test("yes to an exact menu offer adds through real MCP without model claims or checkout", async () => {
  const dish = await db.dish.findFirstOrThrow({ where: { available: true, allergenInfoKnown: true, vegType: "veg", restaurant: { active: true, isOpen: true, city: "Bengaluru" } } });
  const user = await account(dish.restaurantId);
  const offer = await run(user, new ScriptedModel({}, [
    call("get_menu", { restaurant_id: dish.restaurantId }),
    [{ text: `Would you like to add ${dish.name} to your cart?` }],
  ]), "Find a vegetarian meal");
  const providerMustNotRun: AgentModel = {
    async understand() { throw new Error("Consent must not need Gemini"); },
    async *stream() { throw new Error("Consent must not need Gemini"); },
  };
  const result = await run(user, providerMustNotRun, "yes", offer.id);
  assert.ok(result.events.some(e => e.type === "tool_end" && e.name === "add_to_cart" && e.success), JSON.stringify(result.events));
  assert.equal((await db.cartItem.findFirstOrThrow({where:{userId:user.id,dishId:dish.id}})).quantity, 1);
  assert.equal(await db.order.count({where:{userId:user.id}}), 0);
  const repeat = await run(user, new ScriptedModel({}, [[{text:"Please select your next action."}]]), "yes", offer.id);
  assert.ok(!repeat.events.some(e => e.type === "tool_end" && e.name === "add_to_cart"));
  assert.equal((await db.cartItem.findFirstOrThrow({where:{userId:user.id,dishId:dish.id}})).quantity, 1);
});
