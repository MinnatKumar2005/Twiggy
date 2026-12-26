import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parse } from "dotenv";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const file = process.argv[2] ?? "artifacts/submission.env";
const env = parse(readFileSync(file));
const web = `http://127.0.0.1:${env.WEB_PORT_PUBLIC ?? 3200}`,
  mcp = `http://127.0.0.1:${env.MCP_PORT_PUBLIC ?? 3300}`;
const report = {
  startedAt: new Date().toISOString(),
  finishedAt: null,
  status: "RUNNING",
  scope:
    "Local Docker production-mode verification only; no public TLS/domain/Gemini deployment claimed",
  checks: [],
  web,
  mcp,
};
mkdirSync("data/submission", { recursive: true });
let token = "",
  client;
function save() {
  writeFileSync(
    "data/submission/containers.json",
    JSON.stringify(report, null, 2),
  );
}
async function json(base, path, method = "GET", body, cookie) {
  const response = await fetch(base + path, {
    method,
    signal: AbortSignal.timeout(15000),
    headers: {
      ...(body !== undefined
        ? { "Content-Type": "application/json", Origin: web }
        : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.ok(response.ok, `${method} ${path}: HTTP ${response.status}`);
  return { response, data: await response.json() };
}
function checked(name, evidence) {
  report.checks.push({ name, status: "PASS", evidence });
  save();
  console.log(`${name}: PASS`);
}
try {
  assert.equal((await json(web, "/api/health")).data.status, "ok");
  assert.equal((await json(mcp, "/health")).data.status, "ok");
  checked(
    "database-backed readiness",
    "web and independent MCP health endpoints HTTP 200",
  );
  const counts = execFileSync(
    "docker",
    [
      "compose",
      "--env-file",
      file,
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "twiggy",
      "-d",
      "twiggy",
      "-At",
      "-c",
      `SELECT (SELECT count(*) FROM "Restaurant" WHERE "datasetVersion"='twiggy_genie_v1'),(SELECT count(*) FROM "Dish" WHERE "datasetVersion"='twiggy_genie_v1'),(SELECT count(*) FROM "SampleIntent" WHERE "datasetVersion"='twiggy_genie_v1');`,
    ],
    { encoding: "utf8" },
  ).trim();
  assert.equal(counts, "120|3000|40");
  checked("actual container import counts", counts);
  const signup = await json(web, "/api/auth/signup", "POST", {
    name: "Container audit",
    email: `container-${randomUUID()}@test.invalid`,
    password: `Container-${randomUUID()}!`,
  });
  const setCookie = signup.response.headers.get("set-cookie");
  assert.ok(setCookie?.includes("Secure"));
  const cookie = setCookie.split(";")[0];
  const menu = (await json(web, "/api/restaurants/R001")).data;
  const dish = menu.dishes.find(
    (d) => d.veg_type === "veg" && d.allergenInfoKnown && d.available,
  );
  assert.ok(dish);
  await json(
    web,
    "/api/me",
    "PUT",
    {
      name: "Container audit",
      phone: "",
      deliveryAddress: "Container synthetic delivery fixture",
      city: menu.city,
      latitude: menu.lat,
      longitude: menu.lng,
      diet: "veg",
      allergens: [],
      budgetPaise: 1000000,
      preferredCuisines: [],
    },
    cookie,
  );
  await json(
    web,
    "/api/cart/items",
    "POST",
    { dishId: dish.id, quantity: 1 },
    cookie,
  );
  const preview = (await json(web, "/api/orders/preview", "POST", {}, cookie))
    .data;
  assert.ok(preview.confirmation_id);
  const placed = (
    await json(
      web,
      "/api/orders",
      "POST",
      {
        confirmationId: preview.confirmation_id,
        idempotencyKey: randomUUID(),
        confirmed: true,
      },
      cookie,
    )
  ).data;
  assert.equal(placed.status, "PLACED");
  checked(
    "production web signup/profile/cart/confirmation/order",
    "actual session and order, Secure cookie observed",
  );
  const streamAbort = new AbortController();
  const stream = await fetch(`${web}/api/orders/events?orderId=${placed.id}`, {
    headers: { Cookie: cookie },
    signal: streamAbort.signal,
  });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get("content-type"), /event-stream/);
  const reader = stream.body.getReader();
  let first = "";
  const decoder = new TextDecoder();
  while (!first.includes(placed.id)) {
    const chunk = await reader.read();
    assert.equal(chunk.done, false);
    first += decoder.decode(chunk.value, { stream: true });
  }
  await reader.cancel();
  streamAbort.abort();
  checked("production tracking SSE", "owned real order snapshot streamed");
  token = (
    await json(mcp, "/api/eval/token", "POST", {
      diet: "veg",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 1000,
    })
  ).data.token;
  client = new Client({
    name: "submission-container-verification",
    version: "1.0.0",
  });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${mcp}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  assert.equal((await client.listTools()).tools.length, 8);
  async function tool(name, args = {}) {
    const response = await client.callTool({ name, arguments: args });
    const envelope = response.structuredContent;
    assert.equal(envelope.ok, true, JSON.stringify(envelope.error));
    return envelope.data;
  }
  await tool("search_restaurants", {
    city: "Bengaluru",
    is_open: true,
    limit: 3,
  });
  const m = await tool("get_menu", { restaurant_id: "R001" });
  const safe = m.dishes.find(
    (d) =>
      d.veg_type === "veg" &&
      d.available &&
      d.allergenInfoKnown &&
      !d.allergens.some((a) => /peanut|groundnut/i.test(a)),
  );
  assert.ok(safe);
  await tool("add_to_cart", { dish_id: safe.id, quantity: 1 });
  assert.equal((await tool("view_cart")).items.length, 1);
  const p = await tool("preview_order", {
    delivery: {
      address: "Container MCP synthetic fixture",
      city: m.city,
      latitude: m.lat,
      longitude: m.lng,
    },
  });
  assert.ok(p.confirmation_id);
  const order = await tool("place_order", {
    preview_id: p.confirmation_id,
    idempotency_key: randomUUID(),
    confirmed: true,
  });
  assert.equal(
    (await tool("track_order", { order_id: order.id })).id,
    order.id,
  );
  assert.equal(
    (await tool("cancel_order", { order_id: order.id })).status,
    "CANCELLED",
  );
  checked(
    "all eight independent container MCP tools",
    "SDK negotiation, exact token contract, full purchase and cancellation",
  );
  const observed = new Set([placed.status]);
  let state = placed;
  const deadline = Date.now() + 165000;
  while (state.status !== "DELIVERED" && Date.now() < deadline) {
    await delay(1500);
    state = (
      await json(web, `/api/orders/${placed.id}`, "GET", undefined, cookie)
    ).data;
    observed.add(state.status);
  }
  assert.equal(state.status, "DELIVERED");
  for (const status of [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ])
    assert.ok(observed.has(status), `Missing simulator status ${status}`);
  checked("separate container simulator lifecycle", [...observed]);
  report.imageId = execFileSync(
    "docker",
    ["image", "inspect", "twiggy-genie:submission", "--format", "{{.Id}}"],
    { encoding: "utf8" },
  ).trim();
  report.runtimeUser = execFileSync(
    "docker",
    [
      "image",
      "inspect",
      "twiggy-genie:submission",
      "--format",
      "{{.Config.User}}",
    ],
    { encoding: "utf8" },
  ).trim();
  assert.equal(report.runtimeUser, "node");
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = error.message;
  process.exitCode = 1;
  console.log(`container verification: FAIL: ${error.message}`);
} finally {
  if (client) await client.close();
  if (token)
    await fetch(`${mcp}/api/eval/token/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  report.finishedAt = new Date().toISOString();
  save();
}
