import { config } from "dotenv";
import { readFile } from "node:fs/promises";
import type { Prisma } from "@twiggy/database";
config({ path: "packages/database/.env", quiet: true });
const { db } = await import("@twiggy/database");
try {
  const report = JSON.parse(await readFile("data/reports/import.json", "utf8"));
  if (
    typeof report.dataset !== "string" ||
    !Number.isFinite(Date.parse(report.startedAt)) ||
    !Number.isFinite(Date.parse(report.finishedAt)) ||
    !Array.isArray(report.failures)
  )
    throw new Error("Existing import report is invalid.");
  const startedAt = new Date(report.startedAt);
  if (
    !(await db.datasetImportReport.findFirst({
      where: { dataset: report.dataset, startedAt },
    }))
  )
    await db.datasetImportReport.create({
      data: {
        dataset: report.dataset,
        startedAt,
        finishedAt: new Date(report.finishedAt),
        status: report.failures.length ? "FAILED" : "SUCCEEDED",
        report: {
          ...report,
          provenance: "historical-file",
        } as Prisma.InputJsonValue,
      },
    });
  console.log(
    "Existing import report is available in the database (historical-file provenance).",
  );
} finally {
  await db.$disconnect();
}
