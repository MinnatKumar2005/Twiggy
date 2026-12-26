import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parse } from "dotenv";
import pg from "pg";
const url = new URL(parse(readFileSync("packages/database/.env")).DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  throw new Error("MCP tests require local PostgreSQL.");
const admin = new pg.Client({ connectionString: url.toString() });
await admin.connect();
if (
  !(
    await admin.query(
      "SELECT 1 FROM pg_database WHERE datname='twiggy_mcp_test'",
    )
  ).rowCount
)
  await admin.query("CREATE DATABASE twiggy_mcp_test");
await admin.end();
url.pathname = "/twiggy_mcp_test";
const env = {
  ...process.env,
  DATABASE_URL: url.toString(),
  TWIGGY_TEST_RUN: "1",
  ORDER_SIMULATOR_ENABLED: "false",
};
const npm = process.env.npm_execpath;
if (!npm) throw new Error("Run npm run test:mcp");
for (const args of [
  [npm, "run", "migrate:deploy", "--workspace", "@twiggy/database"],
  [npm, "run", "seed", "--workspace", "@twiggy/database"],
  [
    "--import",
    "tsx",
    "--test",
    "--test-concurrency=1",
    ...(process.argv.slice(2).length
      ? process.argv.slice(2)
      : ["scripts/mcp-tests/integration.test.ts"]),
  ],
]) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
