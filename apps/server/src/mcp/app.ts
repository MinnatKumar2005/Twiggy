import { type ErrorRequestHandler, type RequestHandler } from "express";
import cors from "cors";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { db } from "@twiggy/database";
import { ApiError } from "../errors";
import { rateLimit } from "../auth";
import {
  authenticateBearer,
  issueEvaluationToken,
  revokeBearer,
} from "./tokens";
import { createGenieServer } from "./tools";
import { structuredError } from "./errors";

export function createApp() {
  const host = process.env.MCP_HOST ?? "127.0.0.1";
  const allowedHosts = (
    process.env.MCP_ALLOWED_HOSTS ?? "127.0.0.1,localhost,[::1]"
  )
    .split(",")
    .map((s) => s.trim());
  const app = createMcpExpressApp({ host, allowedHosts });
  app.disable("x-powered-by");
  const origins = (
    process.env.MCP_ALLOWED_ORIGINS ??
    "http://localhost:6274,http://127.0.0.1:6274,http://127.0.0.1:3200"
  )
    .split(",")
    .map((s) => s.trim());
  app.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.origin && !origins.includes(req.headers.origin))
      return next(new ApiError(403, "Origin is not allowed."));
    next();
  });
  app.use(
    cors({
      origin: origins,
      methods: ["POST", "GET", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Authorization",
        "Content-Type",
        "Accept",
        "MCP-Protocol-Version",
        "Mcp-Session-Id",
        "Last-Event-ID",
      ],
      exposedHeaders: ["Mcp-Session-Id", "WWW-Authenticate"],
    }),
  );
  // createMcpExpressApp installs its own JSON parser with a 100KB limit.
  const bearer: RequestHandler = async (req, res, next) => {
    try {
      const match = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "");
      if (!match) throw new ApiError(401, "A bearer token is required.");
      await authenticateBearer(match[1]);
      res.locals.token = match[1];
      next();
    } catch (error) {
      next(error);
    }
  };
  app.get("/health", async (_req, res) => {
    await db.$queryRaw`SELECT 1`;
    res.json({ status: "ok", service: "twiggy-genie-mcp" });
  });
  app.post("/api/eval/token", async (req, res) => {
    if (!req.is("application/json"))
      throw new ApiError(415, "Content-Type must be application/json.");
    await rateLimit(`eval-token:ip:${req.ip}`, 100);
    res.json(await issueEvaluationToken(req.body));
  });
  app.post("/api/eval/token/revoke", bearer, async (_req, res) => {
    res.json(await revokeBearer(res.locals.token));
  });
  app.post("/mcp", bearer, async (req, res, next) => {
    const server = createGenieServer(res.locals.token);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.once("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      if (!res.headersSent) next(error);
    }
  });
  app.all("/mcp", bearer, (_req, res) => {
    res.setHeader("Allow", "POST, OPTIONS");
    res.status(405).json({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32000,
        message: "Stateless Streamable HTTP supports POST only.",
      },
    });
  });
  app.use((_req, _res, next) => next(new ApiError(404, "Endpoint not found.")));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) return;
    const normalized =
      error instanceof SyntaxError
        ? new ApiError(400, "Malformed JSON.")
        : error?.type === "entity.too.large"
          ? new ApiError(413, "Request body is too large.")
          : error;
    const detail = structuredError(normalized);
    if (detail.status === 401)
      res.setHeader(
        "WWW-Authenticate",
        'Bearer realm="twiggy-genie", error="invalid_token"',
      );
    res.status(detail.status).json({ error: detail });
  };
  app.use(errors);
  return app;
}
