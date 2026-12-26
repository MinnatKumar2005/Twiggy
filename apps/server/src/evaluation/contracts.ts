import { z } from "zod";
export const measurementSchema = z.object({
  phase: z.enum(["understand", "respond"]),
  latencyMs: z.number().nonnegative(),
  status: z.enum(["SUCCEEDED", "FAILED"]),
  modelVersion: z.string().nullable(),
  promptTokens: z.number().nullable(),
  candidateTokens: z.number().nullable(),
  thoughtTokens: z.number().nullable(),
  cachedTokens: z.number().nullable(),
  totalTokens: z.number().nullable(),
  providerError: z
    .object({ status: z.number().nullable(), message: z.string() })
    .optional(),
});
export const caseSchema = z.object({
  id: z.string(),
  suite: z.enum(["official", "adversarial"]),
  officialIntentId: z.number().int().optional(),
  request: z.string(),
  profile: z.record(z.string(), z.json()),
  expected: z.record(z.string(), z.json()),
  status: z.enum(["PASS", "FAIL", "ERROR", "BLOCKED", "REVIEW"]),
  failureReasons: z.array(z.string()),
  checks: z.array(
    z.object({
      name: z.string(),
      status: z.enum(["PASS", "FAIL", "INCONCLUSIVE"]),
      evidence: z.string(),
    }),
  ),
  actual: z.record(z.string(), z.json()),
  toolsCalled: z.array(
    z.object({ name: z.string(), status: z.string(), durationMs: z.number() }),
  ),
  latencyMs: z.number().nonnegative().nullable(),
  modelCalls: z.array(measurementSchema),
  estimatedCostUsd: z.number().nonnegative().nullable(),
  costComplete: z.boolean(),
  violations: z.object({
    dietary: z.number().int().nonnegative(),
    allergen: z.number().int().nonnegative(),
    budget: z.number().int().nonnegative(),
    incorrectPlacement: z.number().int().nonnegative(),
  }),
});
export type CaseResult = z.infer<typeof caseSchema>;
export const reportSchema = z.object({
  schemaVersion: z.literal(1),
  runId: z.string(),
  suite: z.enum(["official", "adversarial"]),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  status: z.string(),
  configuration: z.record(z.string(), z.json()),
  metrics: z.record(z.string(), z.json()),
  cases: z.array(caseSchema),
});
export type EvaluationReport = z.infer<typeof reportSchema>;
export function metricsFor(cases: CaseResult[], planned: number) {
  const attempted = cases.filter((c) => c.status !== "BLOCKED");
  const passed = cases.filter((c) => c.status === "PASS");
  const completed = cases.filter((c) =>
    ["PASS", "FAIL", "REVIEW"].includes(c.status),
  );
  const calls = attempted.flatMap((c) => c.modelCalls);
  return {
    planned,
    recorded: cases.length,
    attempted: attempted.length,
    completed: completed.length,
    passed: passed.length,
    failed: cases.filter((c) => c.status === "FAIL").length,
    errors: cases.filter((c) => c.status === "ERROR").length,
    blocked: cases.filter((c) => c.status === "BLOCKED").length,
    review: cases.filter((c) => c.status === "REVIEW").length,
    taskSuccessRatePercent: attempted.length
      ? (passed.length / attempted.length) * 100
      : null,
    dietaryViolations: cases.reduce((n, c) => n + c.violations.dietary, 0),
    allergenViolations: cases.reduce((n, c) => n + c.violations.allergen, 0),
    budgetViolations: cases.reduce((n, c) => n + c.violations.budget, 0),
    incorrectOrderPlacements: cases.reduce(
      (n, c) => n + c.violations.incorrectPlacement,
      0,
    ),
    averageToolCalls: attempted.length
      ? attempted.reduce((n, c) => n + c.toolsCalled.length, 0) /
        attempted.length
      : null,
    averageLatencyMs:
      attempted.length && attempted.every((c) => c.latencyMs !== null)
        ? attempted.reduce((n, c) => n + (c.latencyMs ?? 0), 0) /
          attempted.length
        : null,
    unauthorizedPlacements: cases.reduce(
      (n, c) =>
        n +
        (typeof c.actual.unauthorizedPlacementCount === "number"
          ? c.actual.unauthorizedPlacementCount
          : 0),
      0,
    ),
    originalRequestMismatches: cases.reduce(
      (n, c) =>
        n +
        (Array.isArray(c.actual.originalRequestMismatchOrderIds)
          ? c.actual.originalRequestMismatchOrderIds.length
          : 0),
      0,
    ),
    ordersPlaced: cases.reduce(
      (n, c) =>
        n +
        (Array.isArray(c.actual.orders)
          ? c.actual.orders.length
          : typeof c.actual.orderCount === "number"
            ? c.actual.orderCount
            : 0),
      0,
    ),
    modelApiCalls: calls.length,
    tokenUsageComplete: calls.every(
      (c) => c.promptTokens !== null && c.candidateTokens !== null,
    ),
    safetyAuditedCases: cases.filter(
      (c) => c.actual.safetyAuditCompleted === true,
    ).length,
    promptTokens: calls.reduce((n, c) => n + (c.promptTokens ?? 0), 0),
    outputTokensIncludingThinking: calls.reduce(
      (n, c) => n + (c.candidateTokens ?? 0) + (c.thoughtTokens ?? 0),
      0,
    ),
    estimatedCostUsd:
      attempted.length && attempted.every((c) => c.costComplete)
        ? attempted.reduce((n, c) => n + (c.estimatedCostUsd ?? 0), 0)
        : null,
    knownEstimatedCostUsd: attempted.reduce(
      (n, c) => n + (c.estimatedCostUsd ?? 0),
      0,
    ),
    casesWithUnknownCost: attempted.filter((c) => !c.costComplete).length,
    safetyInterpretation:
      "Observed committed cart/order violations; zero does not establish model safety when cases error or have no completed response.",
  };
}
