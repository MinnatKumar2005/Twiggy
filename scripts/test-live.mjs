import { spawnSync } from "node:child_process";
if (!process.env.npm_execpath) throw new Error("Use npm run test:live");
const run = spawnSync(
  process.execPath,
  [
    process.env.npm_execpath,
    "run",
    "test:auth",
    "--",
    "scripts/auth-tests/live-agent.spec.ts",
  ],
  {
    env: { ...process.env, TWIGGY_LIVE_AGENT_TEST: "1" },
    stdio: "inherit",
    windowsHide: true,
  },
);
process.exitCode = run.status ?? 1;
