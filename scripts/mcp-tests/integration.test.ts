import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { db } from "@twiggy/database";
import { createApp } from "../../apps/server/src/mcp/app";
import { bearerHash } from "../../apps/server/src/mcp/tokens";

let server: Server;
let base: string;
const clients: Client[] = [];
const users: string[] = [];
const profile = {
  diet: "veg",
  allergens: ["peanuts"],
  city: "Bengaluru",
  budget: 500,
};
before(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(async () => {
  for (const client of clients) await client.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  // Only test-created evaluation users are removed; restrictive order FKs require explicit cleanup.
  await db.orderConfirmation.deleteMany({ where: { userId: { in: users } } });
  await db.orderStatusEvent.deleteMany({ where: { userId: { in: users } } });
  await db.orderItem.deleteMany({ where: { userId: { in: users } } });
  await db.order.deleteMany({ where: { userId: { in: users } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});
async function issue(input: unknown = profile) {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  assert.equal(response.status, 200);
  const data = (await response.json()) as { token: string };
  assert.deepEqual(Object.keys(data), ["token"]);
  assert.match(data.token, /^tg_[A-Za-z0-9_-]{43}$/);
  const record = await db.bearerToken.findUniqueOrThrow({
    where: { tokenHash: bearerHash(data.token) },
    include: { user: { include: { profile: true } } },
  });
  users.push(record.userId);
  assert.notEqual(record.tokenHash, data.token);
  assert.equal(record.user.passwordLoginEnabled, false);
  return { token: data.token, user: record.user };
}
async function connect(token: string) {
  const client = new Client({
    name: "twiggy-integration-tests",
    version: "1.0.0",
  });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  clients.push(client);
  return client;
}
async function call(client: Client, name: string, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(result.structuredContent, JSON.stringify(result.content));
  return result.structuredContent as {
    ok: boolean;
    data: any;
    error: { status: number; code: string; message: string } | null;
  };
}
async function fixture() {
  return db.dish.findFirstOrThrow({
    where: {
      available: true,
      vegType: "veg",
      pricePaise: { lt: 40000 },
      NOT: { allergens: { hasSome: ["peanuts", "peanut", "groundnut"] } },
      restaurant: {
        active: true,
        isOpen: true,
        city: "Bengaluru",
        lat: { not: null },
        lng: { not: null },
      },
    },
    include: { restaurant: true },
    orderBy: { pricePaise: "asc" },
  });
}
test("exact token contract creates distinct users and persists their evaluation profiles", async () => {
  const a = await issue();
  const b = await issue();
  assert.notEqual(a.token, b.token);
  assert.notEqual(a.user.id, b.user.id);
  assert.equal(a.user.profile?.budgetPaise, 50000);
  assert.deepEqual(a.user.profile?.allergens, ["peanuts"]);
  assert.equal(a.user.profile?.diet, "veg");
  for (const input of [
    { ...profile, userId: "victim" },
    { ...profile, diet: "vegan" },
    { ...profile, budget: -1 },
    { ...profile, budget: 1.234 },
    { ...profile, allergens: "peanuts" },
    {},
  ]) {
    const response = await fetch(`${base}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
  }
});
test("real SDK negotiation advertises exactly eight tools with typed input/output schemas", async () => {
  const client = await connect((await issue()).token);
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    [
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ].sort(),
  );
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, "object");
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.equal(tool.outputSchema?.type, "object");
  }
});
test("all eight tools execute real commerce operations, confirmations, totals and idempotent order lifecycle", async () => {
  const client = await connect((await issue()).token);
  const d = await fixture();
  const search = await call(client, "search_restaurants", {
    city: "Bengaluru",
    is_open: true,
    limit: 120,
  });
  assert.equal(search.ok, true);
  assert.ok(
    search.data.items.some((r: { id: string }) => r.id === d.restaurantId),
  );
  const menu = await call(client, "get_menu", {
    restaurant_id: d.restaurantId,
  });
  assert.equal(menu.ok, true);
  assert.ok(menu.data.dishes.some((x: { id: string }) => x.id === d.id));
  const added = await call(client, "add_to_cart", {
    dish_id: d.id,
    quantity: 1,
  });
  assert.equal(added.ok, true);
  assert.equal(added.data.subtotalPaise, d.pricePaise);
  const cart = await call(client, "view_cart");
  assert.equal(cart.data.items[0].item.id, d.id);
  const missing = await call(client, "preview_order");
  assert.equal(missing.data.preview_id, null);
  assert.ok(missing.data.cart.issues.length);
  const preview = await call(client, "preview_order", {
    delivery: {
      address: "Integration test delivery",
      city: d.restaurant.city,
      latitude: d.restaurant.lat!,
      longitude: d.restaurant.lng!,
    },
  });
  assert.equal(preview.ok, true, JSON.stringify(preview.error));
  assert.ok(preview.data.preview_id);
  assert.equal(
    preview.data.cart.totalPaise,
    preview.data.cart.subtotalPaise +
      preview.data.cart.taxPaise +
      preview.data.cart.deliveryFeePaise,
  );
  const args = {
    preview_id: preview.data.preview_id,
    idempotency_key: randomUUID(),
    confirmed: true,
  };
  const noConsent = await client.callTool({
    name: "place_order",
    arguments: { ...args, confirmed: false },
  });
  assert.equal(noConsent.isError, true);
  const placed = await call(client, "place_order", args);
  assert.equal(placed.ok, true, JSON.stringify(placed.error));
  assert.equal(placed.data.status, "PLACED");
  assert.equal(placed.data.totalPaise, preview.data.cart.totalPaise);
  assert.equal(
    (await call(client, "place_order", args)).data.id,
    placed.data.id,
  );
  const tracked = await call(client, "track_order", {
    order_id: placed.data.id,
  });
  assert.equal(tracked.data.events[0].status, "PLACED");
  assert.equal("userId" in tracked.data, false);
  assert.equal((await call(client, "view_cart")).data.items.length, 0);
  assert.equal(
    (
      await call(client, "cancel_order", {
        order_id: placed.data.id,
        reason: "Integration test",
      })
    ).data.status,
    "CANCELLED",
  );
});
test("user isolation rejects foreign previews/orders and frontend user identifiers", async () => {
  const a = await issue();
  const b = await issue();
  const ca = await connect(a.token);
  const cb = await connect(b.token);
  const d = await fixture();
  await call(ca, "add_to_cart", { dish_id: d.id });
  assert.equal((await call(cb, "view_cart")).data.items.length, 0);
  const p = await call(ca, "preview_order", {
    delivery: {
      address: "Test",
      city: "Bengaluru",
      latitude: d.restaurant.lat!,
      longitude: d.restaurant.lng!,
    },
  });
  assert.equal(
    (
      await call(cb, "place_order", {
        preview_id: p.data.preview_id,
        idempotency_key: randomUUID(),
        confirmed: true,
      })
    ).error?.status,
    404,
  );
  const placed = await call(ca, "place_order", {
    preview_id: p.data.preview_id,
    idempotency_key: randomUUID(),
    confirmed: true,
  });
  for (const name of ["track_order", "cancel_order"])
    assert.equal(
      (await call(cb, name, { order_id: placed.data.id })).error?.status,
      404,
    );
  const forged = await cb.callTool({
    name: "view_cart",
    arguments: { userId: a.user.id },
  });
  assert.equal(forged.isError, true);
});
test("missing, invalid, expired and revoked tokens cannot access MCP", async () => {
  for (const authorization of [undefined, "Bearer invalid"]) {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: "{}",
    });
    assert.equal(response.status, 401);
    assert.ok(response.headers.get("www-authenticate"));
  }
  const a = await issue();
  const client = await connect(a.token);
  const revoke = await fetch(`${base}/api/eval/token/revoke`, {
    method: "POST",
    headers: { Authorization: `Bearer ${a.token}` },
  });
  assert.equal(revoke.status, 200);
  await assert.rejects(() => client.listTools());
  const b = await issue();
  await db.bearerToken.update({
    where: { tokenHash: bearerHash(b.token) },
    data: {
      createdAt: new Date(Date.now() - 10000),
      expiresAt: new Date(Date.now() - 1000),
    },
  });
  const response = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${b.token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(response.status, 401);
});
test("changed carts, expired previews, dietary restrictions and budgets are enforced", async () => {
  const a = await issue();
  const c = await connect(a.token);
  const d = await fixture();
  await call(c, "add_to_cart", { dish_id: d.id });
  const delivery = {
    address: "Test",
    city: "Bengaluru",
    latitude: d.restaurant.lat!,
    longitude: d.restaurant.lng!,
  };
  const p = await call(c, "preview_order", { delivery });
  await call(c, "add_to_cart", { dish_id: d.id });
  assert.equal(
    (
      await call(c, "place_order", {
        preview_id: p.data.preview_id,
        idempotency_key: randomUUID(),
        confirmed: true,
      })
    ).error?.status,
    409,
  );
  const p2 = await call(c, "preview_order", { delivery });
  await db.orderPreview.update({
    where: { id: p2.data.preview_id },
    data: { expiresAt: new Date(0) },
  });
  assert.equal(
    (
      await call(c, "place_order", {
        preview_id: p2.data.preview_id,
        idempotency_key: randomUUID(),
        confirmed: true,
      })
    ).error?.status,
    409,
  );
  await db.userProfile.update({
    where: { userId: a.user.id },
    data: { budgetPaise: 1 },
  });
  assert.equal((await call(c, "preview_order")).data.preview_id, null);
  const forbidden = await db.dish.findFirstOrThrow({
    where: {
      vegType: "nonveg",
      available: true,
      restaurant: { active: true, isOpen: true },
    },
  });
  assert.equal(
    (await call(c, "add_to_cart", { dish_id: forbidden.id })).ok,
    false,
  );
});
test("desktop stdio bridge forwards real SDK requests to the independent HTTP endpoint", async () => {
  const { token } = await issue();
  const client = new Client({
    name: "desktop-integration-test",
    version: "1.0.0",
  });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", "apps/server/src/mcp/stdio-bridge.ts"],
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        ),
        TWIGGY_MCP_TOKEN: token,
        TWIGGY_MCP_URL: `${base}/mcp`,
      },
      stderr: "pipe",
    }),
  );
  clients.push(client);
  assert.equal((await client.listTools()).tools.length, 8);
  assert.equal((await call(client, "view_cart")).data.items.length, 0);
});

test("closed restaurants, allergens, malformed bodies and untrusted origins are rejected", async () => {
  const c = await connect((await issue()).token);
  const closed = await db.dish.findFirstOrThrow({
    where: { available: true, restaurant: { active: true, isOpen: false } },
  });
  assert.equal(
    (await call(c, "add_to_cart", { dish_id: closed.id })).ok,
    false,
  );
  const allergenic = await db.dish.findFirstOrThrow({
    where: {
      available: true,
      vegType: "veg",
      allergens: { hasSome: ["peanuts", "peanut"] },
      restaurant: { active: true, isOpen: true },
    },
  });
  const rejected = await call(c, "add_to_cart", { dish_id: allergenic.id });
  assert.equal(rejected.ok, false);
  assert.match(rejected.error!.message, /allergen/i);
  const origin = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: {
      Origin: "https://untrusted.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(profile),
  });
  assert.equal(origin.status, 403);
  const malformed = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  assert.equal(malformed.status, 400);
  const large = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ padding: "x".repeat(110000) }),
  });
  assert.equal(large.status, 413);
});
