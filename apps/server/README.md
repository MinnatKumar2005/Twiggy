# Server services

Shared auth, catalogue, commerce, confirmation safety, memory and admin services are used by Next.js HTTP adapters and the independent MCP service. The Gemini agent calls the official MCP client instead of importing commerce mutations.

Start MCP from the repository root with `npm run mcp:start`; `/mcp` uses real Streamable HTTP on port 3300. Start `npm run orders:simulate` separately for simulated lifecycle progress. The website remains on port 3200.

Canonical documentation: [Architecture](../../ARCHITECTURE.md), [MCP setup](../../MCP_SETUP.md), [API](../../API.md), [Security](../../SECURITY.md), [Deployment](../../docs/DEPLOYMENT.md).
