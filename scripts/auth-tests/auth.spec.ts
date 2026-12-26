import { test, expect, type APIRequestContext } from "@playwright/test";
import { db } from "../../packages/database/src";
import { createHash, randomUUID } from "node:crypto";
const origin = "http://localhost:3100";
const password = "Long-and-unique-test-password!";
const profile = {
  name: "Isolation Test",
  phone: "+91 9876543210",
  deliveryAddress: "42 Test Lane",
  city: "Bengaluru",
  latitude: 13.04221,
  longitude: 77.61355,
  diet: "jain",
  allergens: ["peanuts"],
  budgetPaise: 100000,
  preferredCuisines: ["Indian", "Italian"],
};
const headers = { Origin: origin };
async function signup(api: APIRequestContext) {
  const email = `test-${randomUUID()}@example.com`;
  expect(
    (
      await api.post("/api/auth/signup", {
        headers,
        data: { name: "Test Explorer", email, password },
      })
    ).status(),
  ).toBe(201);
  return email;
}
test.afterAll(async () => {
  await db.$disconnect();
});

test("signup, password hashing, normalized duplicate email, cookie, persistence and logout revocation", async ({
  playwright,
}) => {
  const api = await playwright.request.newContext({ baseURL: origin });
  const email = await signup(api);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  expect(user.passwordHash).toMatch(/^\$argon2id\$/);
  expect(user.passwordHash).not.toContain(password);
  const session = (await api.storageState()).cookies.find(
    (c) => c.name === "twiggy_session",
  )!;
  expect(session.httpOnly).toBe(true);
  expect(session.sameSite).toBe("Lax");
  expect(
    await db.session.findUnique({ where: { tokenHash: session.value } }),
  ).toBeNull();
  expect(
    await db.session.findUnique({
      where: {
        tokenHash: createHash("sha256").update(session.value).digest("hex"),
      },
    }),
  ).not.toBeNull();
  expect(
    (
      await api.post("/api/auth/signup", {
        headers,
        data: { name: "Duplicate", email: email.toUpperCase(), password },
      })
    ).status(),
  ).toBe(409);
  expect((await api.put("/api/me", { headers, data: profile })).status()).toBe(
    200,
  );
  expect((await api.get("/api/me")).status()).toBe(200);
  await expect((await api.get("/api/me")).json()).resolves.toMatchObject({
    email,
    profile: { diet: "jain", allergens: ["peanuts"], budgetPaise: 100000 },
  });
  expect(
    (await api.post("/api/auth/logout", { headers, data: {} })).status(),
  ).toBe(200);
  expect((await api.get("/api/me")).status()).toBe(401);
  const stolen = await playwright.request.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Cookie: `twiggy_session=${session.value}` },
  });
  expect((await stolen.get("/api/me")).status()).toBe(401);
  expect(
    (
      await api.post("/api/auth/login", {
        headers,
        data: { email, password: "incorrect-password" },
      })
    ).status(),
  ).toBe(401);
  expect(
    (
      await api.post("/api/auth/login", {
        headers,
        data: { email: email.toUpperCase(), password },
      })
    ).status(),
  ).toBe(200);
  await expect((await api.get("/api/me")).json()).resolves.toMatchObject({
    profile: { city: "Bengaluru" },
  });
  await api.dispose();
  await stolen.dispose();
});

test("strict two-user isolation for carts, orders, conversations, logs, memory and evaluation results", async ({
  playwright,
}) => {
  const a = await playwright.request.newContext({ baseURL: origin });
  const b = await playwright.request.newContext({ baseURL: origin });
  await signup(a);
  await signup(b);
  const ua = await (await a.get("/api/me")).json();
  const ub = await (await b.get("/api/me")).json();
  expect(
    (
      await a.patch("/api/cart", {
        headers,
        data: { dishId: "D0003", delta: 1, userId: ub.id },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await a.patch("/api/cart", {
        headers,
        data: { dishId: "D0003", delta: 1 },
      })
    ).status(),
  ).toBe(200);
  let cartA = await (await a.get("/api/cart")).json();
  expect((await (await b.get("/api/cart")).json()).items).toHaveLength(0);
  expect((await b.get(`/api/cart?userId=${ua.id}`)).status()).toBe(400);
  await a.put("/api/me", { headers, data: profile });
  cartA = await (await a.get("/api/cart")).json();
  const confirmation = await (
    await a.post("/api/orders/preview", { headers, data: {} })
  ).json();
  const key = randomUUID();
  const placed = await a.post("/api/orders", {
    headers,
    data: {
      idempotencyKey: key,
      confirmationId: confirmation.preview_id,
      confirmed: true,
    },
  });
  expect(placed.status()).toBe(200);
  const order = await placed.json();
  expect(order.totalPaise).toBe(38515);
  expect(order.confirmation).not.toBeNull();
  expect(
    (
      await a.post("/api/orders", {
        headers,
        data: {
          idempotencyKey: key,
          confirmationId: confirmation.preview_id,
          confirmed: true,
        },
      })
    ).status(),
  ).toBe(200);
  expect(await db.order.count({ where: { userId: ua.id } })).toBe(1);
  expect((await b.get(`/api/orders/${order.id}`)).status()).toBe(404);
  expect(await (await b.get("/api/orders")).json()).toEqual([]);
  const c = await (
    await a.post("/api/conversations", {
      headers,
      data: { title: "Private cravings" },
    })
  ).json();
  expect(
    (
      await a.post(`/api/conversations/${c.id}/messages`, {
        headers,
        data: { content: "No peanuts please" },
      })
    ).status(),
  ).toBe(200);
  for (const response of [
    await b.get(`/api/conversations/${c.id}`),
    await b.post(`/api/conversations/${c.id}/messages`, {
      headers,
      data: { content: "intrusion" },
    }),
    await b.delete(`/api/conversations/${c.id}`, { headers, data: {} }),
  ])
    expect(response.status()).toBe(404);
  expect(
    (
      await a.post(`/api/conversations/${c.id}/messages`, {
        headers,
        data: { content: "fake role", role: "ASSISTANT" },
      })
    ).status(),
  ).toBe(400);
  await a.put("/api/preferences", {
    headers,
    data: { key: "spice", value: "mild" },
  });
  expect(await (await b.get("/api/preferences")).json()).toEqual([]);
  expect(
    (
      await a.put("/api/preferences", {
        headers,
        data: { key: "nullable", value: null },
      })
    ).status(),
  ).toBe(200);
  const run = await db.evaluationRun.create({
    data: {
      userId: ua.id,
      name: "Private evaluation",
      results: { create: { caseName: "isolation", passed: true } },
    },
  });
  await db.toolExecutionLog.create({
    data: {
      conversationId: c.id,
      userId: ua.id,
      toolName: "test",
      status: "OK",
      durationMs: 5,
    },
  });
  expect((await b.get(`/api/evaluations/${run.id}`)).status()).toBe(404);
  expect(await (await b.get("/api/tool-logs")).json()).toEqual([]);
  const cartB = await db.cart.findUniqueOrThrow({ where: { userId: ub.id } });
  await expect(
    db.cartItem.create({
      data: { cartId: cartB.id, userId: ua.id, dishId: "D0003", quantity: 1 },
    }),
  ).rejects.toThrow();
  await expect(
    db.message.create({
      data: {
        conversationId: c.id,
        userId: ub.id,
        role: "USER",
        content: "foreign",
      },
    }),
  ).rejects.toThrow();
  await expect(
    db.orderItem.create({
      data: {
        orderId: order.id,
        userId: ub.id,
        dishId: "D0003",
        name: "foreign",
        unitPricePaise: 1,
        quantity: 1,
      },
    }),
  ).rejects.toThrow();
  expect((await a.get("/api/admin")).status()).toBe(403);
  await expect(
    db.orderConfirmation.create({ data: { orderId: order.id, userId: ub.id } }),
  ).rejects.toThrow();
  await expect(
    db.toolExecutionLog.create({
      data: {
        conversationId: c.id,
        userId: ub.id,
        toolName: "foreign",
        status: "OK",
        durationMs: 0,
      },
    }),
  ).rejects.toThrow();
  await expect(
    db.evaluationResult.create({
      data: { runId: run.id, userId: ub.id, caseName: "foreign", passed: true },
    }),
  ).rejects.toThrow();
  await expect(
    db.cartItem.create({
      data: { cartId: cartB.id, userId: ub.id, dishId: "D0026", quantity: -1 },
    }),
  ).rejects.toThrow();
  await a.dispose();
  await b.dispose();
});

test("CSRF, validation, forged and expired sessions, throttling and protected routes", async ({
  playwright,
}) => {
  const api = await playwright.request.newContext({ baseURL: origin });
  expect((await api.get("/api/cart")).status()).toBe(401);
  const pageResponse = await api.get("/dashboard", { maxRedirects: 0 });
  expect([307, 303]).toContain(pageResponse.status());
  expect(pageResponse.headers().location).toContain("/login");
  expect(
    (
      await api.post("/api/auth/signup", {
        headers: { Origin: "https://untrusted.example" },
        data: {},
      })
    ).status(),
  ).toBe(403);
  expect((await api.post("/api/auth/signup", { data: {} })).status()).toBe(403);
  expect(
    (
      await api.post("/api/auth/signup", {
        headers,
        data: { email: "invalid", name: "", password: "short" },
      })
    ).status(),
  ).toBe(400);
  const email = await signup(api);
  const state = await api.storageState();
  const cookie = state.cookies.find((c) => c.name === "twiggy_session")!;
  await db.session.update({
    where: {
      tokenHash: createHash("sha256").update(cookie.value).digest("hex"),
    },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  expect((await api.get("/api/me")).status()).toBe(401);
  const forged = await playwright.request.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Cookie: "twiggy_session=invalid" },
  });
  expect((await forged.get("/api/orders")).status()).toBe(401);
  for (let i = 0; i < 10; i++)
    expect(
      (
        await api.post("/api/auth/login", {
          headers,
          data: { email, password: "wrong-password-here" },
        })
      ).status(),
    ).toBe(401);
  expect(
    (
      await api.post("/api/auth/login", { headers, data: { email, password } })
    ).status(),
  ).toBe(429);
  await api.dispose();
  await forged.dispose();
});

test("browser signup, saved profile, reload-persistent cart and logout", async ({
  page,
}) => {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Browser Explorer");
  await page
    .getByLabel("Email address")
    .fill(`browser-${randomUUID()}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/dashboard");
  await page.goto("/profile");
  await page.getByLabel("City", { exact: true }).fill("Pune");
  await page.getByLabel("Delivery address").fill("9 Browser Road");
  await page.getByLabel("Diet", { exact: true }).selectOption("eggetarian");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Your profile has been saved." }),
  ).toHaveText("Your profile has been saved.");
  await page.reload();
  await expect(page.getByLabel("City", { exact: true })).toHaveValue("Pune");
  await page.goto("/dashboard");
  // Persistence is tested independently of external Gemini credentials.
  const saved = await page.request.post("/api/conversations", {
    headers,
    data: { title: "A private persistent craving" },
  });
  expect(saved.status()).toBe(200);
  const conversation = await saved.json();
  expect(
    (
      await page.request.post(
        `/api/conversations/${conversation.id}/messages`,
        { headers, data: { content: "A private persistent craving" } },
      )
    ).status(),
  ).toBe(200);
  await page.reload();
  await page
    .getByLabel("Conversation history")
    .selectOption({ label: "A private persistent craving" });
  await expect(
    page.locator(".chat-message").getByText("A private persistent craving"),
  ).toBeVisible();
  await page.goto("/restaurants/R001");
  await page.getByLabel("Menu diet").selectOption("eggetarian");
  await page.waitForResponse(
    (r) =>
      r.url().includes("/api/dishes?") && r.url().includes("diet=eggetarian"),
  );
  await page.getByRole("button", { name: "ADD", exact: true }).first().click();
  await page.getByRole("link", { name: "Open cart", exact: true }).click();
  await expect(page.locator(".checkout-item")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".checkout-item")).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/dashboard", "/profile", "/cart", "/orders"]) {
    await page.goto(route);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      `${route} mobile overflow`,
    ).toBe(false);
  }
  await page.goto("/cart");
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL("/login");
  await page.goto("/cart");
  await expect(page).toHaveURL("/login");
});
