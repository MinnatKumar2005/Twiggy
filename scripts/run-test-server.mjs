import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const mcp =
  process.env.TWIGGY_LIVE_AGENT_TEST === "1"
    ? spawn(
        process.execPath,
        ["--import", "tsx", "apps/server/src/mcp/start.ts"],
        {
          env: { ...process.env, MCP_HOST: "127.0.0.1", MCP_PORT: "3302" },
          stdio: "inherit",
          windowsHide: true,
        },
      )
    : null;
const child = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    "dev",
    "--port",
    "3100",
    "--hostname",
    "127.0.0.1",
  ],
  { cwd: "apps/web", env: process.env, stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    child.kill(signal);
    mcp?.kill(signal);
  });
child.on("exit", (code) => {
  mcp?.kill();
  process.exit(code ?? 0);
});
