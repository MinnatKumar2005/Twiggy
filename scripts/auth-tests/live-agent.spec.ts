import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import { db } from "../../packages/database/src";
test.skip(
  process.env.TWIGGY_LIVE_AGENT_TEST !== "1",
  "Opt-in real Gemini and MCP browser test; never replaced with fake responses.",
);
test.afterAll(async () => db.$disconnect());
test("live Gemini streams real MCP traces and synchronizes the cart through a multi-turn confirmed purchase", async ({
  page,
}) => {
  test.setTimeout(240000);
  const startedAt = new Date().toISOString();
  const headers = { Origin: "http://localhost:3100" };
  const email = `live-browser-${randomUUID()}@test.invalid`;
  expect(
    (
      await page.request.post("/api/auth/signup", {
        headers,
        data: {
          name: "Live browser test",
          email,
          password: "Live-agent-test-password-123!",
        },
      })
    ).status(),
  ).toBe(201);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const r = await db.restaurant.findUniqueOrThrow({ where: { id: "R001" } });
  const dish = await db.dish.findFirstOrThrow({
    where: {
      restaurantId: r.id,
      available: true,
      vegType: "veg",
      allergenInfoKnown: true,
      pricePaise: { lt: 30000 },
    },
    orderBy: { id: "asc" },
  });
  expect(
    (
      await page.request.put("/api/me", {
        headers,
        data: {
          name: "Live browser test",
          phone: "",
          deliveryAddress: "Live browser synthetic delivery fixture",
          city: r.city,
          latitude: r.lat,
          longitude: r.lng,
          diet: "veg",
          allergens: [],
          budgetPaise: 1000000,
          preferredCuisines: [],
        },
      })
    ).status(),
  ).toBe(200);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  async function send(message: string) {
    const button = page.getByRole("button", {
      name: "Send message",
      exact: true,
    });
    await page.getByLabel("Message Genie").fill(message);
    await expect(button).toBeEnabled({ timeout: 120000 });
    await button.click();
  }
  await send(
    `Add one portion of ${dish.name} from ${r.name} (${r.id}, dish ${dish.id}) and preview my current cart. Use my saved delivery details.`,
  );
  await expect
    .poll(
      async () =>
        await db.cartItem.count({
          where: { userId: user.id, dishId: dish.id },
        }),
      { timeout: 120000 },
    )
    .toBe(1);
  await expect(
    page.locator(".cart-items").getByText(dish.name, { exact: true }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel("MCP tool executions")).toBeVisible();
  await send("Make it two");
  await expect
    .poll(
      async () =>
        (
          await db.cartItem.findFirst({
            where: { userId: user.id, dishId: dish.id },
          })
        )?.quantity,
      { timeout: 120000 },
    )
    .toBe(2);
  await send(
    "Preview my current cart",
  );
  await expect(
    page.getByRole("button", { name: "Confirm order", exact: true }),
  ).toBeEnabled({ timeout: 120000 });
  await send("yes");
  await expect
    .poll(() => db.order.count({ where: { userId: user.id } }), {
      timeout: 30000,
    })
    .toBe(1);
  await expect(page.locator(".cart-items")).toHaveCount(0, { timeout: 15000 });
  const logs = await db.mcpExecutionLog.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "asc" },
  });
  assertTools(logs.map((l) => l.toolName));
  await page.screenshot({
    path: "artifacts/live-agent-browser.png",
    fullPage: true,
  });
  await mkdir("data/submission", { recursive: true });
  await writeFile(
    "data/submission/live-browser.json",
    JSON.stringify(
      {
        startedAt,
        finishedAt: new Date().toISOString(),
        status: "PASS",
        provider: "Google Gemini",
        transport: "Streamable HTTP",
        turns: 4,
        realMcpCalls: logs.map((l) => ({ name: l.toolName, status: l.status })),
        cartQuantityBeforePurchase: 2,
        ordersPlaced: 1,
        cartCleared: true,
        scope:
          "Chrome browser with real provider and isolated HTTP MCP/PostgreSQL stack, not a hosted deployment.",
      },
      null,
      2,
    ),
  );
});
function assertTools(names: string[]) {
  for (const required of [
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
  ])
    expect(names).toContain(required);
}
