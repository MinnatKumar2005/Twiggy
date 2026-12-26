import { createServer, request } from "node:http";
export function createGateway({ webPort = 3000, mcpPort = 3300 } = {}) {
  return createServer((req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    // Fixed loopback targets only. Forward original Host/Origin and auth headers
    // so the existing MCP host allowlist, bearer and CSRF checks still run.
    const upstream = request({ hostname: "127.0.0.1", port: pathname === "/mcp" || pathname === "/health" ? mcpPort : webPort,
      path: req.url, method: req.method, headers: req.headers }, incoming => {
      res.writeHead(incoming.statusCode ?? 502, incoming.headers);
      incoming.pipe(res);
      incoming.on("error", () => res.destroy());
    });
    upstream.on("error", () => {
      if (res.headersSent) res.destroy();
      else { res.writeHead(502, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify({ error: "Service is starting. Try again shortly." })); }
    });
    req.on("aborted", () => upstream.destroy());
    res.on("close", () => { if (!res.writableFinished) upstream.destroy(); });
    req.pipe(upstream);
  });
}
