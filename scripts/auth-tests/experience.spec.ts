import { test, expect, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { db } from "../../packages/database/src";
const headers = { Origin: "http://localhost:3100" };
test.afterAll(async () => db.$disconnect());
async function account(api: APIRequestContext) {
  const email = `experience-ui-${randomUUID()}@test.invalid`;
  expect(
    (
      await api.post("/api/auth/signup", {
        headers,
        data: {
          name: "Experience UI",
          email,
          password: "Strong-experience-password-123!",
        },
      })
    ).status(),
  ).toBe(201);
  expect(
    (
      await api.put("/api/me", {
        headers,
        data: {
          name: "Experience UI",
          phone: "",
          deliveryAddress: "Test delivery",
          city: "Bengaluru",
          latitude: 13.04221,
          longitude: 77.61355,
          diet: "veg",
          allergens: [],
          budgetPaise: 1000000,
          preferredCuisines: [],
        },
      })
    ).status(),
  ).toBe(200);
  return db.user.findUniqueOrThrow({ where: { email } });
}
async function place(api: APIRequestContext) {
  expect(
    (
      await api.post("/api/cart/items", {
        headers,
        data: { dishId: "D0001", quantity: 1 },
      })
    ).status(),
  ).toBe(200);
  const preview = await (
    await api.post("/api/orders/preview", { headers, data: {} })
  ).json();
  const response = await api.post("/api/orders", {
    headers,
    data: {
      confirmationId: preview.preview_id,
      idempotencyKey: randomUUID(),
      confirmed: true,
    },
  });
  expect(response.status()).toBe(200);
  return response.json();
}
async function advance(orderId: string) {
  await db.order.update({
    where: { id: orderId },
    data: { nextTransitionAt: new Date(0) },
  });
  // A separate real simulator process writes the transition to PostgreSQL.
  execFileSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/order-simulator.ts",
      "--once",
      "--order",
      orderId,
    ],
    {
      cwd: process.cwd(),
      env: process.env,
      stdio: "pipe",
      windowsHide: true,
      timeout: 20000,
    },
  );
}
test("live tracking receives all lifecycle transitions from a separate backend worker without reload", async ({
  request,
  page,
  playwright,
}) => {
  test.setTimeout(120000);
  const user = await account(request);
  const order = await place(request);
  const other = await playwright.request.newContext({
    baseURL: "http://localhost:3100",
  });
  await account(other);
  expect(
    (await other.get(`/api/orders/events?orderId=${order.id}`)).status(),
  ).toBe(404);
  expect((await other.get(`/api/orders/${order.id}/tracking`)).status()).toBe(
    404,
  );
  expect(
    (await other.get(`/api/orders/history?userId=${user.id}`)).status(),
  ).toBe(400);
  await other.dispose();
  await page.context().addCookies((await request.storageState()).cookies);
  await page.goto(`/orders/${order.id}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByLabel("Current order status")).toHaveText(
    "Order placed",
  );
  await expect(
    page.getByText(`Order ID: ${order.id}`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Order progress timeline")).toBeVisible();
  for (const label of ["Accepted", "Preparing", "On the way", "Delivered"]) {
    await advance(order.id);
    await expect(page.getByLabel("Current order status")).toHaveText(label, {
      timeout: 10000,
    });
  }
  await expect(
    page.getByRole("button", { name: "Cancel order", exact: true }),
  ).toHaveCount(0);
  expect(
    (
      await db.userPreferenceMemory.findUniqueOrThrow({
        where: { userId_key: { userId: user.id, key: "derived:orders" } },
      })
    ).value,
  ).toBeTruthy();
});

test("SSE session revocation stops an open tracking stream and unauthenticated requests fail", async ({
  request,
}) => {
  await account(request);
  const order = await place(request);
  const cookies = (await request.storageState()).cookies
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const abort = new AbortController();
  const deadline = setTimeout(() => abort.abort(), 20000);
  try {
    const response = await fetch(
      `http://127.0.0.1:3100/api/orders/events?orderId=${order.id}`,
      { headers: { Cookie: cookies }, signal: abort.signal },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let content = "";
    while (!content.includes("event: orders") || !content.includes(order.id)) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error("Tracking stream ended early");
      content += decoder.decode(chunk.value, { stream: true });
    }
    expect(content).toContain(order.id);
    expect(
      (await request.post("/api/auth/logout", { headers, data: {} })).status(),
    ).toBe(200);
    while (!content.includes("session_expired")) {
      const chunk = await reader.read();
      if (chunk.done) break;
      content += decoder.decode(chunk.value, { stream: true });
    }
    expect(content).toContain("session_expired");
    await reader.cancel();
  } finally {
    clearTimeout(deadline);
    abort.abort();
  }
  expect((await request.get("/api/orders/events")).status()).toBe(401);
});

test("history cancellation and favourite restaurant controls use private backend records", async ({
  request,
  page,
}) => {
  await account(request);
  const order = await place(request);
  await page.context().addCookies((await request.storageState()).cookies);
  await page.goto(`/orders/${order.id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Cancel order", exact: true }).click();
  await page
    .getByRole("button", { name: "Yes, cancel order", exact: true })
    .click();
  await expect(page.getByLabel("Current order status")).toHaveText("Cancelled");
  await page.goto("/restaurants/R001", { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: "Save favourite", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Saved favourite", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goto("/profile", { waitUntil: "domcontentloaded" });
  await expect(page.getByLabel("Your food memory")).toBeVisible();
  expect(
    (await (await request.get("/api/favourites")).json()).some(
      (f: { restaurantId: string }) => f.restaurantId === "R001",
    ),
  ).toBe(true);
  await page.getByRole("button", { name: /Remove favourite/ }).click();
  await expect(
    page.getByRole("button", { name: /Remove favourite/ }),
  ).toHaveCount(0);
  expect(await (await request.get("/api/favourites")).json()).toEqual([]);
});

test("admin pages and all dashboard data require the current database role", async ({
  request,
  page,
}) => {
  const user = await account(request);
  await page.context().addCookies((await request.storageState()).cookies);
  expect((await request.get("/api/admin")).status()).toBe(403);
  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "This bite wandered off." }),
  ).toBeVisible();
  await db.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
  expect((await request.get("/api/admin")).status()).toBe(200);
  await page.goto("/admin");
  await expect(page.getByText("Total dishes", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Dataset import reports" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "MCP execution logs" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  await db.user.update({ where: { id: user.id }, data: { role: "USER" } });
  expect((await request.get("/api/admin")).status()).toBe(403);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "This bite wandered off." }),
  ).toBeVisible();
});
