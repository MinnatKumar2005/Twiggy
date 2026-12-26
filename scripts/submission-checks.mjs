import { spawnSync, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const npm = process.env.npm_execpath;
if (!npm) throw new Error("Use npm run submission:check");
mkdirSync("artifacts/submission", { recursive: true });
mkdirSync("data/submission", { recursive: true });
const checks = [
  ["typescript", [npm, "run", "typecheck"]],
  ["evaluation-typescript", [npm, "run", "typecheck:evaluation"]],
  ["eslint", [npm, "run", "lint"]],
  ["unit", [npm, "run", "test:evaluation"]],
  ["dataset", ["--import", "tsx", "scripts/verify-dataset.ts"]],
  ["secrets", ["scripts/security-scan.mjs"]],
  ["dependency-audit", [npm, "audit", "--json"]],
];
const report = {
  startedAt: new Date().toISOString(),
  finishedAt: null,
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  worktreeDirty: !!execFileSync("git", ["status", "--porcelain"], {
    encoding: "utf8",
  }).trim(),
  checks: [],
};
for (const [name, args] of checks) {
  const startedAt = new Date().toISOString();
  const run = spawnSync(process.execPath, args, {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    windowsHide: true,
  });
  writeFileSync(
    `artifacts/submission/${name}.log`,
    (run.stdout ?? "") + (run.stderr ?? ""),
  );
  const result = {
    name,
    startedAt,
    finishedAt: new Date().toISOString(),
    status: run.status === 0 ? "PASS" : "FAIL",
    exitCode: run.status,
    log: `artifacts/submission/${name}.log`,
  };
  report.checks.push(result);
  if (name === "dependency-audit" && run.stdout) {
    try {
      const audit = JSON.parse(run.stdout);
      result.vulnerabilities = audit.metadata?.vulnerabilities;
    } catch {}
  }
  writeFileSync("data/submission/checks.json", JSON.stringify(report, null, 2));
  console.log(`${name}: ${result.status}`);
  if (run.status !== 0) console.log((run.stdout ?? "").slice(-1800));
}
report.finishedAt = new Date().toISOString();
writeFileSync("data/submission/checks.json", JSON.stringify(report, null, 2));
if (report.checks.some((c) => c.status !== "PASS")) process.exitCode = 1;
