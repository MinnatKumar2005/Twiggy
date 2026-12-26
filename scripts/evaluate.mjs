import {
  readFileSync,
  mkdirSync,
  openSync,
  writeFileSync,
  closeSync,
  unlinkSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { parse } from "dotenv";
import pg from "pg";
const privateEnv = parse(readFileSync("packages/database/.env"));
const webEnv = parse(readFileSync("apps/web/.env.local"));
const mainUrl = process.env.DATABASE_URL ?? privateEnv.DATABASE_URL;
const url = new URL(mainUrl);
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  throw new Error("Evaluation provisioning requires local PostgreSQL.");
mkdirSync("artifacts", { recursive: true });
const lockPath = "artifacts/evaluation.lock";
let lock;
try {
  lock = openSync(lockPath, "wx");
} catch {
  throw new Error(
    "An evaluation lock exists. Ensure no evaluation is running before removing artifacts/evaluation.lock.",
  );
}
writeFileSync(
  lock,
  JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
);
try {
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  if (
    !(
      await admin.query("SELECT 1 FROM pg_database WHERE datname='twiggy_eval'")
    ).rowCount
  )
    await admin.query("CREATE DATABASE twiggy_eval");
  await admin.end();
  url.pathname = "/twiggy_eval";
  const env = {
    ...privateEnv,
    ...webEnv,
    ...process.env,
    DATABASE_URL: url.toString(),
    EVALUATION_PUBLISH_DATABASE_URL: mainUrl,
    TWIGGY_TEST_RUN: "1",
    ORDER_SIMULATOR_ENABLED: "false",
  };
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error("Use npm run evaluate");
  for (const args of [
    [npm, "run", "migrate:deploy", "--workspace", "@twiggy/database"],
    [npm, "run", "seed", "--workspace", "@twiggy/database"],
    ["--import", "tsx", "scripts/evaluation/run.ts", ...process.argv.slice(2)],
  ]) {
    const result = spawnSync(process.execPath, args, { env, stdio: "inherit" });
    if (result.status !== 0)
      throw new Error(
        `Evaluation subprocess failed with exit ${result.status ?? 1}`,
      );
  }
} finally {
  closeSync(lock);
  unlinkSync(lockPath);
}
