import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parse } from "dotenv";
import pg from "pg";
const env = parse(readFileSync("packages/database/.env"));
const url = new URL(env.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  throw new Error("Test provisioning is restricted to local PostgreSQL.");
const admin = new pg.Client({ connectionString: url.toString() });
await admin.connect();
const exists = await admin.query(
  "SELECT 1 FROM pg_database WHERE datname = 'twiggy_auth_test'",
);
if (!exists.rowCount) await admin.query("CREATE DATABASE twiggy_auth_test");
await admin.end();
url.pathname = "/twiggy_auth_test";
const live = process.env.TWIGGY_LIVE_AGENT_TEST === "1";
const liveEnv = live ? parse(readFileSync("apps/web/.env.local")) : {};
const testEnv = {
  ...process.env,
  DATABASE_URL: url.toString(),
  APP_ORIGIN: "http://localhost:3100",
  TEST_BASE_URL: "http://localhost:3100",
  TWIGGY_TEST_RUN: "1",
  GEMINI_API_KEY: live
    ? (process.env.GEMINI_API_KEY ?? liveEnv.GEMINI_API_KEY ?? "")
    : "",
  GEMINI_MODEL: liveEnv.GEMINI_MODEL ?? "gemini-3.5-flash-lite",
  GENIE_MCP_URL: "http://127.0.0.1:3302/mcp",
  ORDER_SIMULATOR_ENABLED: "true",
  ORDER_ACCEPT_SECONDS: "1",
  ORDER_PREPARE_SECONDS: "1",
  ORDER_DISPATCH_SECONDS: "1",
  ORDER_DELIVER_SECONDS: "1",
};
const npm = process.env.npm_execpath;
if (!npm) throw new Error("Run using npm run test:auth.");
for (const args of [
  ["run", "migrate:deploy", "--workspace", "@twiggy/database"],
  ["run", "seed", "--workspace", "@twiggy/database"],
  [
    "exec",
    "--",
    "playwright",
    "test",
    "--config",
    "playwright.auth.config.ts",
    ...process.argv.slice(2),
  ],
]) {
  const result = spawnSync(process.execPath, [npm, ...args], {
    env: testEnv,
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
