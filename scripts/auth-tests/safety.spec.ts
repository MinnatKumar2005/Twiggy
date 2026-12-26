import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { db } from "../../packages/database/src";
const headers = { Origin: "http://localhost:3100" };
test.afterAll(async () => db.$disconnect());

test("website waits for preview and additional explicit confirmation over ₹2,000", async ({
  request,
  page,
}) => {
  const email = `confirm-ui-${randomUUID()}@test.invalid`;
  expect(
    (
      await request.post("/api/auth/signup", {
        headers,
        data: {
          name: "Confirmation test",
          email,
          password: "A-secure-test-password-123!",
        },
      })
    ).status(),
  ).toBe(201);
  expect(
    (
      await request.put("/api/me", {
        headers,
        data: {
          name: "Confirmation test",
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
  expect(
    (
      await request.post("/api/cart/items", {
        headers,
        data: { dishId: "D0001", quantity: 6 },
      })
    ).status(),
  ).toBe(200);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const cart = await (await request.get("/api/cart")).json();
  expect(
    (
      await request.post("/api/orders", {
        headers,
        data: {
          idempotencyKey: randomUUID(),
          cartVersion: cart.version,
          quoteToken: cart.quoteToken,
        },
      })
    ).status(),
  ).toBe(400);
  await page.context().addCookies((await request.storageState()).cookies);
  await page.goto("/cart");
  await page
    .getByRole("button", { name: "Preview order", exact: true })
    .click();
  await expect(page.getByLabel("Checkout preview")).toBeVisible();
  expect(await db.order.count({ where: { userId: user.id } })).toBe(0);
  const yes = page.getByRole("button", {
    name: "Yes, confirm hackathon order",
    exact: true,
  });
  await expect(yes).toBeDisabled();
  await page
    .getByRole("checkbox", { name: /additionally confirm this order exceeds/ })
    .check();
  await expect(yes).toBeEnabled();
  await yes.click();
  await expect(page).toHaveURL("/orders");
  const order = await db.order.findFirstOrThrow({ where: { userId: user.id } });
  expect(order.totalPaise).toBeGreaterThan(200000);
  expect(order.sourceConfirmationId).toMatch(/^cf_/);
  expect(
    (
      await db.orderPreview.findUniqueOrThrow({
        where: { id: order.sourceConfirmationId! },
      })
    ).consumedAt,
  ).not.toBeNull();
});
