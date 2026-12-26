import { test, expect } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { db } from "../../packages/database/src";
import { reportSchema } from "../../apps/server/src/evaluation/contracts";
import { publishReport } from "../../apps/server/src/evaluation/persistence";
test.afterAll(async () => db.$disconnect());
test("evaluation dashboard renders a real saved run and rechecks admin role on every API call", async ({
  page,
}) => {
  test.setTimeout(120000);
  const email = `evaluation-ui-${randomUUID()}@test.invalid`;
  expect(
    (
      await page.request.post("/api/auth/signup", {
        headers: { Origin: "http://localhost:3100" },
        data: {
          name: "Evaluation reviewer",
          email,
          password: "Strong-evaluation-password-123!",
        },
      })
    ).status(),
  ).toBe(201);
  expect((await page.request.get("/api/admin/evaluations")).status()).toBe(403);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const files = (await readdir("data/evaluations"))
    .filter((f) => f.startsWith("eval-adversarial-") && f.endsWith(".json"))
    .sort();
  if (!files.length)
    throw new Error(
      "Run npm run evaluate:adversarial before the dashboard evidence test.",
    );
  const report = reportSchema.parse(
    JSON.parse(await readFile(`data/evaluations/${files.at(-1)}`, "utf8")),
  );
  await publishReport(process.env.DATABASE_URL!, report);
  await db.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
  const detail = await page.request.get(
    `/api/admin/evaluations/${report.runId}`,
  );
  expect(detail.status()).toBe(200);
  expect((await detail.json()).metrics).toEqual(report.metrics);
  await page.goto("/evaluations", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "Genie evaluation lab." }),
  ).toBeVisible();
  await page.getByLabel("Recorded run").selectOption(report.runId);
  await expect(
    page.locator("summary").filter({ hasText: report.cases[0].id }),
  ).toBeVisible();
  await page.locator("summary").filter({ hasText: report.cases[0].id }).click();
  await expect(
    page
      .locator("details")
      .filter({
        has: page.locator("summary").filter({ hasText: report.cases[0].id }),
      })
      .getByText("Expected / profile", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/evaluation-dashboard.png",
    fullPage: true,
  });
  await db.user.update({ where: { id: user.id }, data: { role: "USER" } });
  expect(
    (await page.request.get(`/api/admin/evaluations/${report.runId}`)).status(),
  ).toBe(403);
  expect((await page.request.get("/api/evaluations")).status()).toBe(200);
  expect(await (await page.request.get("/api/evaluations")).json()).toEqual([]);
  await db.user.delete({ where: { id: user.id } });
});
