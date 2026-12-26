// A real protocol bridge for clients that only launch local stdio servers.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const token = process.env.TWIGGY_MCP_TOKEN;
if (!token)
  throw new Error("Set TWIGGY_MCP_TOKEN in the desktop MCP configuration.");
const url = new URL(process.env.TWIGGY_MCP_URL ?? "http://127.0.0.1:3300/mcp");
if (
  url.protocol !== "https:" &&
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
)
  throw new Error("Remote MCP connections require HTTPS.");
const client = new Client({ name: "twiggy-desktop-bridge", version: "1.0.0" });
await client.connect(
  new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }),
);
const server = new Server(
  { name: "twiggy-genie", version: "1.0.0" },
  {
    capabilities: { tools: {} },
    instructions:
      "Use the real Twiggy Genie commerce tools. Obtain explicit confirmation before ordering.",
  },
);
server.setRequestHandler(ListToolsRequestSchema, () => client.listTools());
server.setRequestHandler(CallToolRequestSchema, (request) =>
  client.callTool(request.params),
);
await server.connect(new StdioServerTransport());
process.stdin.on("end", () => {
  void client.close();
  void server.close();
});
