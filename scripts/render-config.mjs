export function renderConfig(mode, source) {
  const env = { ...source };
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const port = env.PORT ?? "10000";
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error("Invalid PORT");
  if (mode === "mcp") {
    env.MCP_HOST = "0.0.0.0";
    env.MCP_PORT = port;
    const hosts = ["127.0.0.1", "localhost", env.RENDER_EXTERNAL_HOSTNAME, env.MCP_INTERNAL_HOST];
    env.MCP_ALLOWED_HOSTS = [...new Set([...hosts, ...(env.MCP_ALLOWED_HOSTS ?? "").split(",")].filter(Boolean))].join(",");
    return { env, args: ["--import", "tsx", "apps/server/src/mcp/start.ts"] };
  }
  if (!["web", "worker"].includes(mode)) throw new Error("Expected web, mcp or worker");
  const host = env.MCP_INTERNAL_HOST;
  if (!host || !/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error("A valid MCP_INTERNAL_HOST is required");
  env.GENIE_MCP_URL = `http://${host}:10000/mcp`;
  env.GENIE_MCP_TRUSTED_HTTP_HOSTS = host;
  if (mode === "worker") return { env, args: ["--import", "tsx", "scripts/order-simulator.ts"] };
  const origin = new URL(env.APP_ORIGIN || env.RENDER_EXTERNAL_URL);
  if (origin.protocol !== "https:" || origin.pathname !== "/" || origin.search || origin.hash || origin.username || origin.password) throw new Error("A public HTTPS APP_ORIGIN is required");
  env.APP_ORIGIN = origin.origin;
  return { env, args: ["node_modules/next/dist/bin/next", "start", "apps/web", "--hostname", "0.0.0.0", "--port", port] };
}
