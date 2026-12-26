import { spawn } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { renderConfig } from "./render-config.mjs";
const mode = process.argv[2];
const { env, args } = renderConfig(mode, process.env);
if (mode !== "mcp") {
  const health = new URL("/health", env.GENIE_MCP_URL);
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(health, { signal: AbortSignal.timeout(4000) })).ok) { ready = true; break; } } catch {}
    console.log("Waiting for MCP/database readiness");
    await setTimeout(5000);
  }
  if (!ready) throw new Error("MCP did not become ready; check migration/import and MCP logs");
}
const child = spawn(process.execPath, args, { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("error", () => { console.error("Application process failed to start"); process.exitCode = 1; });
child.on("exit", code => { process.exitCode = code ?? 1; });
