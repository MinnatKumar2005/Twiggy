import { test } from "node:test";
import assert from "node:assert/strict";
import { renderConfig } from "./render-config.mjs";
const base = { DATABASE_URL: "postgresql://test.invalid/db", MCP_INTERNAL_HOST: "twiggy-mcp-abcd", RENDER_EXTERNAL_URL: "https://twiggy-web-test.onrender.com" };
test("Render web uses its real HTTPS origin and exact internal MCP hostname", () => {
  const { env, args } = renderConfig("web", base);
  assert.equal(env.APP_ORIGIN, base.RENDER_EXTERNAL_URL);
  assert.equal(env.GENIE_MCP_URL, "http://twiggy-mcp-abcd:10000/mcp");
  assert.equal(env.GENIE_MCP_TRUSTED_HTTP_HOSTS, base.MCP_INTERNAL_HOST);
  assert.equal(args.at(-1), "10000");
});
test("Render MCP accepts only explicit internal/public and loopback hosts", () => {
  const { env } = renderConfig("mcp", { ...base, RENDER_EXTERNAL_HOSTNAME: "twiggy-mcp-test.onrender.com", PORT: "12345" });
  assert.equal(env.MCP_PORT, "12345");
  assert.deepEqual(env.MCP_ALLOWED_HOSTS.split(","), ["127.0.0.1", "localhost", "twiggy-mcp-test.onrender.com", "twiggy-mcp-abcd"]);
});
test("Render worker uses the existing order simulator", () => {
  assert.equal(renderConfig("worker", base).args.at(-1), "scripts/order-simulator.ts");
});
test("Render configuration rejects absent database, unsafe host/origin and invalid ports", () => {
  assert.throws(() => renderConfig("web", {}));
  for (const override of [{ MCP_INTERNAL_HOST: "host/unsafe" }, { APP_ORIGIN: "http://example.com" }, { PORT: "0" }, { APP_ORIGIN: "https://example.com/path" }]) assert.throws(() => renderConfig("web", { ...base, ...override }));
});
