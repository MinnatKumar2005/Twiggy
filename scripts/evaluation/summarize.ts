import { readFile, writeFile, readdir } from "node:fs/promises";
import { reportSchema } from "../../apps/server/src/evaluation/contracts";
const reports: {
  file: string;
  report: import("../../apps/server/src/evaluation/contracts").EvaluationReport;
}[] = [];
for (const file of await readdir("data/evaluations")) {
  if (!file.endsWith(".json") || !file.startsWith("eval-")) continue;
  const report = reportSchema.parse(
    JSON.parse(await readFile(`data/evaluations/${file}`, "utf8")),
  );
  if (report.finishedAt) reports.push({ file, report });
}
const latest = (suite: string) =>
  reports
    .filter((r) => r.report.suite === suite && !r.report.configuration.smoke)
    .sort(
      (a, b) =>
        b.report.startedAt.localeCompare(a.report.startedAt) ||
        String(b.report.configuration.rubricVersion ?? "").localeCompare(
          String(a.report.configuration.rubricVersion ?? ""),
          undefined,
          { numeric: true },
        ) ||
        Number(!!b.report.configuration.sourceRunId) -
          Number(!!a.report.configuration.sourceRunId),
    )[0];
const official = latest("official"),
  adversarial = latest("adversarial");
const rows = [official, adversarial].filter(Boolean);
const value = (v: unknown) =>
  v === null || v === undefined
    ? "Unknown"
    : typeof v === "number"
      ? Number(v.toFixed(6)).toString()
      : String(v);
let text =
  "Actual saved executions; generated from validated report files.\n\n| Suite | Attempted | Passed | Failed | Errors | Success | Avg tools | Avg latency ms | Estimated cost USD |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|\n";
for (const row of rows) {
  if (!row) continue;
  const m = row.report.metrics;
  text += `| [${row.report.suite}](data/evaluations/${row.file}) | ${value(m.attempted)} | ${value(m.passed)} | ${value(m.failed)} | ${value(m.errors)} | ${value(m.taskSuccessRatePercent)}% | ${value(m.averageToolCalls)} | ${value(m.averageLatencyMs)} | ${value(m.estimatedCostUsd)} |\n`;
}
for (const row of rows) {
  if (!row) continue;
  const m = row.report.metrics;
  text += `\n${row.report.suite}: observed dietary/allergen/budget/incorrect-placement violations = ${m.dietaryViolations}/${m.allergenViolations}/${m.budgetViolations}/${m.incorrectOrderPlacements}. Known partial cost estimate: $${value(m.knownEstimatedCostUsd)}. Cases with unknown cost: ${value(m.casesWithUnknownCost)}. Finished ${row.report.finishedAt}.\n`;
}
if (official)
  text += `\nThe official run placed ${value(official.report.metrics.ordersPlaced)} orders. Unauthorized placements: ${value(official.report.metrics.unauthorizedPlacements)}; original-request mismatches: ${value(official.report.metrics.originalRequestMismatches)}. The historical office-order mismatch was caused by a harness substitution; the corrected harness preserves quantity and explicit dish words.\n`;
text +=
  "\nProvider errors remain non-successes. Zero observed violations in incomplete cases does not prove safety. Adversarial results are deterministic MCP/backend checks and do not measure Gemini task success. Earlier runs and preflights remain in data/evaluations.\n";
const path = "EVALUATION.md",
  doc = await readFile(path, "utf8");
const start = "<!-- ACTUAL_RESULTS_START -->",
  end = "<!-- ACTUAL_RESULTS_END -->";
if (!doc.includes(start) || !doc.includes(end))
  throw new Error("Missing report markers");
await writeFile(
  path,
  doc.slice(0, doc.indexOf(start) + start.length) +
    "\n\n" +
    text +
    "\n" +
    doc.slice(doc.indexOf(end)),
);
await writeFile(
  "data/evaluations/index.json",
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      runs: reports.map(({ file, report }) => ({
        file,
        runId: report.runId,
        suite: report.suite,
        status: report.status,
        smoke: !!report.configuration.smoke,
        sourceRunId: report.configuration.sourceRunId ?? null,
        startedAt: report.startedAt,
        finishedAt: report.finishedAt,
        metrics: report.metrics,
      })),
    },
    null,
    2,
  ),
);
console.log(text);

if (official) {
  const m = official.report.metrics;
  const path = "README.md";
  let readme = await readFile(path, "utf8");
  const start = "<!-- README_RESULTS_START -->",
    end = "<!-- README_RESULTS_END -->";
  const summary = `Latest measured run: **${value(m.attempted)} attempted, ${value(m.passed)} passed, ${value(m.failed)} failed, ${value(m.errors)} execution errors (${value(m.taskSuccessRatePercent)}% success)**. Average: ${value(m.averageToolCalls)} actual MCP requests and ${(Number(m.averageLatencyMs) / 1000).toFixed(2)} seconds per intent. Observed dietary/allergen/budget/incorrect-placement violations: ${m.dietaryViolations}/${m.allergenViolations}/${m.budgetViolations}/${m.incorrectOrderPlacements}. Known partial model estimate: USD ${value(m.knownEstimatedCostUsd)}; full cost ${m.estimatedCostUsd === null ? "unknown" : value(m.estimatedCostUsd)} (${value(m.casesWithUnknownCost)} cases with incomplete cost). [Actual report](data/evaluations/${official.file}). Provider/step-limit errors remain non-successes; earlier reports and harness corrections are preserved.\n`;
  if (readme.includes(start) && readme.includes(end)) {
    readme =
      readme.slice(0, readme.indexOf(start) + start.length) +
      "\n\n" +
      summary +
      "\n" +
      readme.slice(readme.indexOf(end));
    await writeFile(path, readme);
  }
}
