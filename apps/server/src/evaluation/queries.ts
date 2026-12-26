import { db } from "@twiggy/database";
import type { AuthUser } from "../auth";
import { assertAdmin } from "../admin";
import { ApiError } from "../errors";
export async function evaluationQuery(user: AuthUser, id?: string) {
  await assertAdmin(user);
  if (!id)
    return db.evaluationRun.findMany({
      where: { suite: { in: ["official", "adversarial"] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 30,
      select: {
        id: true,
        name: true,
        suite: true,
        status: true,
        createdAt: true,
        finishedAt: true,
        metrics: true,
        configuration: true,
      },
    });
  const run = await db.evaluationRun.findFirst({
    where: { id, suite: { in: ["official", "adversarial"] } },
    include: { results: { orderBy: { caseName: "asc" } } },
  });
  if (!run) throw new ApiError(404, "Evaluation run not found.");
  return run;
}
