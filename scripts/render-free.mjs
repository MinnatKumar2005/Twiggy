import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";
import { freeConfig } from "./render-free-config.mjs";
import { createGateway } from "./render-gateway.mjs";
const { env, port } = freeConfig(process.env);
Object.assign(process.env, env);
const children = new Set();
let stopping = false;
function start(args, extra = {}) {
  const child = spawn(process.execPath, args, { env: { ...env, ...extra }, stdio: "inherit" });
  children.add(child);
  child.once("exit", () => children.delete(child));
  return child;
}
async function init(args) {
  const child = start(args);
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error("Database initialization failed; inspect preceding logs");
}
// Prisma CLI is a JS entry point, so this works on Linux and Windows.
await init(["node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "packages/database/prisma.config.ts"]);
const { db } = await import("@twiggy/database");
const counts = await Promise.all([
  db.restaurant.count({ where: { datasetVersion: "twiggy_genie_v1" } }),
  db.dish.count({ where: { datasetVersion: "twiggy_genie_v1" } }),
  db.sampleIntent.count({ where: { datasetVersion: "twiggy_genie_v1" } }),
]);
if (counts.join(",") !== "120,3000,40") await init(["--import", "tsx", "packages/database/prisma/seed.ts"]);
else console.log("Dataset already imported: 120 restaurants, 3000 dishes, 40 intents");
const { createApp } = await import("../apps/server/src/mcp/app.ts");
const { runSimulatorTick } = await import("../apps/server/src/order-simulator.ts");
const mcp = createApp().listen(3300, "127.0.0.1");
await once(mcp, "listening");
const web = start(["--max-old-space-size=192", "node_modules/next/dist/bin/next", "start", "apps/web", "--hostname", "127.0.0.1", "--port", "3000"]);
const gateway = createGateway();
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  gateway.close();
  mcp.close();
  for (const child of children) child.kill("SIGTERM");
  await db.$disconnect().catch(() => {});
  process.exitCode = code;
  // Long-lived SSE connections must not prevent container shutdown.
  setTimeout(5000).then(() => process.exit(code)).catch(() => {});
}
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => void stop());
web.once("exit", code => { if (!stopping) void stop(code || 1); });
let ready = false;
for (let i = 0; i < 60 && !stopping; i++) {
  try { if ((await fetch("http://127.0.0.1:3000/api/health", { signal: AbortSignal.timeout(2000) })).ok) { ready = true; break; } } catch {}
  await setTimeout(1000);
}
if (!ready) { await stop(1); throw new Error("Next.js did not become ready"); }
gateway.listen(port, "0.0.0.0");
await once(gateway, "listening");
console.log(`Twiggy free demo ready on port ${port}; real MCP at /mcp`);
while (!stopping) {
  try { await runSimulatorTick(); } catch { console.error("Simulator tick failed; retrying on next interval"); }
  await setTimeout(5000);
}
