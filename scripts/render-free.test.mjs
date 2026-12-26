import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { freeConfig } from "./render-free-config.mjs";
import { createGateway } from "./render-gateway.mjs";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
test("free Blueprint provisions only free web/database plans, without a paid worker or release job", () => {
  const plan = parse(readFileSync(new URL("../render.yaml", import.meta.url), "utf8"));
  assert.equal(plan.services.length, 1);
  assert.equal(plan.databases.length, 1);
  for (const resource of [...plan.services, ...plan.databases]) assert.equal(resource.plan, "free");
  assert.equal(plan.services[0].type, "web");
  assert.equal(plan.services[0].preDeployCommand, undefined);
});
test("free config binds real same-origin MCP to loopback and preserves production protections", () => {
  const { env, port } = freeConfig({ DATABASE_URL: "postgresql://test.invalid/db", RENDER_EXTERNAL_URL: "https://demo.onrender.com" });
  assert.equal(port, 10000);
  assert.equal(env.APP_ORIGIN, "https://demo.onrender.com");
  assert.equal(env.GENIE_MCP_URL, "http://127.0.0.1:3300/mcp");
  assert.equal(env.MCP_HOST, "127.0.0.1");
  assert.equal(env.ORDER_SIMULATOR_ENABLED, "true");
  assert.ok(env.MCP_ALLOWED_HOSTS.includes("demo.onrender.com"));
  for (const extra of [{ PORT: "3300" }, { APP_ORIGIN: "http://unsafe.invalid" }, { DATABASE_URL: "" }]) assert.throws(() => freeConfig({ DATABASE_URL: "postgresql://test.invalid/db", RENDER_EXTERNAL_URL: "https://demo.onrender.com", ...extra }));
});
test("gateway preserves MCP bearer/host checks, request bodies, statuses and streaming", async () => {
  const web = createServer((req,res) => { res.end("web:" + req.url); });
  const mcp = createServer(async (req,res) => {
    if (req.headers.authorization !== "Bearer test-token") { res.writeHead(401, {"WWW-Authenticate":"Bearer"}); res.end("unauthorized"); return; }
    let body = ""; for await (const chunk of req) body += chunk;
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ host:req.headers.host, body })}\n\n`);
    setTimeout(() => res.end("data: done\n\n"), 100);
  });
  web.listen(0,"127.0.0.1"); mcp.listen(0,"127.0.0.1");
  await Promise.all([once(web,"listening"),once(mcp,"listening")]);
  const gateway = createGateway({webPort:web.address().port,mcpPort:mcp.address().port});
  gateway.listen(0,"127.0.0.1"); await once(gateway,"listening");
  try {
    const url=`http://127.0.0.1:${gateway.address().port}`;
    assert.equal(await (await fetch(url+"/dashboard")).text(),"web:/dashboard");
    const denied=await fetch(url+"/mcp",{method:"POST"}); assert.equal(denied.status,401); assert.equal(denied.headers.get("www-authenticate"),"Bearer"); await denied.text();
    const allowed=await fetch(url+"/mcp",{method:"POST",headers:{Authorization:"Bearer test-token",Host:"demo.onrender.com"},body:"real request body"});
    const reader=allowed.body.getReader(); const first=await reader.read();
    const text=new TextDecoder().decode(first.value); assert.match(text,/real request body/); assert.ok(text.includes(new URL(url).host)); assert.ok(!text.includes("data: done"));
    while(!(await reader.read()).done) {}
  } finally { for(const s of [gateway,web,mcp]) { s.closeAllConnections(); await new Promise(resolve=>s.close(resolve)); } }
});
