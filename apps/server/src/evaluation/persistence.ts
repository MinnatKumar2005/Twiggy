import { createDatabase, Prisma } from "@twiggy/database";
import { reportSchema, type EvaluationReport } from "./contracts";
export async function publishReport(url: string, input: EvaluationReport) {
  const report = reportSchema.parse(input);
  const database = createDatabase(url);
  try {
    await database.$transaction(async (tx) => {
      const owner = await tx.user.upsert({
        where: { email: `report-${report.runId}@evaluation.invalid` },
        update: {},
        create: {
          email: `report-${report.runId}@evaluation.invalid`,
          passwordHash: "DISABLED",
          passwordLoginEnabled: false,
        },
      });
      await tx.evaluationRun.upsert({
        where: { id: report.runId },
        create: {
          id: report.runId,
          userId: owner.id,
          name: `${report.suite} evaluation`,
          suite: report.suite,
          status: report.status,
          configuration: report.configuration as Prisma.InputJsonValue,
          metrics: report.metrics as Prisma.InputJsonValue,
          createdAt: new Date(report.startedAt),
          finishedAt: report.finishedAt ? new Date(report.finishedAt) : null,
        },
        update: {
          status: report.status,
          metrics: report.metrics as Prisma.InputJsonValue,
          finishedAt: report.finishedAt ? new Date(report.finishedAt) : null,
        },
      });
      // A checkpoint replaces only this run's results atomically.
      await tx.evaluationResult.deleteMany({
        where: { runId: report.runId, userId: owner.id },
      });
      if (report.cases.length)
        await tx.evaluationResult.createMany({
          data: report.cases.map((c) => ({
            runId: report.runId,
            userId: owner.id,
            caseName: c.id,
            status: c.status,
            passed: c.status === "PASS",
            score: c.status === "PASS" ? 1 : c.status === "FAIL" ? 0 : null,
            details: c as unknown as Prisma.InputJsonValue,
          })),
        });
    });
  } finally {
    await database.$disconnect();
  }
}
