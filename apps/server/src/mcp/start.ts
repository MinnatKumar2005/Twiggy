import { config } from "dotenv";
import { fileURLToPath } from "node:url";
config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});
config({
  path: fileURLToPath(new URL("../../../web/.env.local", import.meta.url)),
  quiet: true,
});
config({
  path: fileURLToPath(
    new URL("../../../../packages/database/.env", import.meta.url),
  ),
  quiet: true,
});
const { createApp } = await import("./app");
const { db } = await import("@twiggy/database");
const host = process.env.MCP_HOST ?? "127.0.0.1";
const port = Number(process.env.MCP_PORT ?? 3300);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Invalid MCP_PORT");
await db.$queryRaw`SELECT 1`;
const http = createApp().listen(port, host, () =>
  console.log(`Twiggy Genie MCP listening at http://${host}:${port}/mcp`),
);
http.requestTimeout = 30000;
http.headersTimeout = 10000;
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    http.close(() => {
      void db.$disconnect().then(() => process.exit(0));
    });
    http.closeIdleConnections();
  });
