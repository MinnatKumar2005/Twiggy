import { test, expect } from "@playwright/test";
import { db } from "../../packages/database/src";
import { bearerHash } from "../../apps/server/src/mcp/tokens";

test.afterAll(async () => db.$disconnect());

test("website exposes exact public evaluation-token contract without a browser session", async ({
  request,
}) => {
  const input = {
    diet: "veg",
    allergens: ["peanuts"],
    city: "Bengaluru",
    budget: 500,
  };
  const response = await request.post("/api/eval/token", { data: input });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const body = await response.json();
  expect(Object.keys(body)).toEqual(["token"]);
  const record = await db.bearerToken.findUniqueOrThrow({
    where: { tokenHash: bearerHash(body.token) },
    include: { user: { include: { profile: true } } },
  });
  expect(record.user.profile?.budgetPaise).toBe(50000);
  expect(record.user.passwordLoginEnabled).toBe(false);
  const invalid = await request.post("/api/eval/token", {
    data: { ...input, userId: record.userId },
  });
  expect(invalid.status()).toBe(400);
  await db.user.delete({ where: { id: record.userId } });
});
