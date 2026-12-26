export function freeConfig(source) {
  const env = { ...source, NODE_ENV: "production" };
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const port = Number(env.PORT ?? "10000");
  if (!Number.isInteger(port) || port < 1 || port > 65535 || [3000, 3300].includes(port)) throw new Error("Invalid public PORT");
  const origin = new URL(env.APP_ORIGIN || env.RENDER_EXTERNAL_URL);
  if (origin.protocol !== "https:" || origin.pathname !== "/" || origin.search || origin.hash || origin.username || origin.password) throw new Error("A public HTTPS APP_ORIGIN is required");
  env.APP_ORIGIN = origin.origin;
  env.MCP_HOST = "127.0.0.1";
  env.MCP_PORT = "3300";
  env.MCP_ALLOWED_HOSTS = [...new Set(["127.0.0.1", "localhost", origin.hostname, env.RENDER_EXTERNAL_HOSTNAME].filter(Boolean))].join(",");
  env.MCP_ALLOWED_ORIGINS = [origin.origin, "http://localhost:6274", "http://127.0.0.1:6274"].join(",");
  env.GENIE_MCP_URL = "http://127.0.0.1:3300/mcp";
  env.GENIE_MCP_TRUSTED_HTTP_HOSTS = "";
  env.ORDER_SIMULATOR_ENABLED = "true";
  return { env, port };
}
