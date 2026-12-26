import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { db } from "../../packages/database/src";
test.afterAll(async () => db.$disconnect());

test("Genie requires a real session and same-origin requests, and reports missing configuration without fake replies", async ({
  request,
  page,
}) => {
  const headers = { Origin: "http://localhost:3100" };
  expect(
    (
      await request.post("/api/genie", { headers, data: { message: "Hello" } })
    ).status(),
  ).toBe(401);
  const email = `genie-${randomUUID()}@test.invalid`;
  expect(
    (
      await request.post("/api/auth/signup", {
        headers,
        data: {
          email,
          name: "Genie test",
          password: "A-strong-test-password-123!",
        },
      })
    ).status(),
  ).toBe(201);
  expect(
    (
      await request.post("/api/genie", {
        headers: { Origin: "https://untrusted.example" },
        data: { message: "Hello" },
      })
    ).status(),
  ).toBe(403);
  const response = await request.post("/api/genie", {
    headers,
    data: { message: "Find vegetarian food under 300 rupees" },
  });
  expect(response.status()).toBe(503);
  expect((await response.json()).error.message).toContain("not configured");
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  expect(await db.conversation.count({ where: { userId: user.id } })).toBe(0);
  await page
    .context()
    .addCookies(await request.storageState().then((s) => s.cookies));
  await page.goto("/dashboard");
  await page
    .getByLabel("Message Genie")
    .fill("Find vegetarian food under 300 rupees");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "not configured" }),
  ).toBeVisible();
  await expect(page.getByLabel("MCP tool executions")).toHaveCount(0);
  await db.user.delete({ where: { id: user.id } });
});
