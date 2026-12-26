# Twiggy Genie MCP

This is an independent Node.js server using the official `@modelcontextprotocol/sdk` and Streamable HTTP. Every tool reads or mutates the same PostgreSQL commerce records used by the website. There are no simulated tool responses. It uses stateless transport: each POST has its own SDK server/transport, carries its bearer token, and returns JSON. No MCP session ID or sticky routing is required. GET and DELETE return 405; this is not a legacy SSE endpoint.

## Run locally

From the repository root, with Node 22.12+ and PostgreSQL running:

```powershell
npm install
npm run db:generate
npm run db:migrate
npm run data:import
npm run mcp:start
```

The server reads `packages/database/.env` and optional `apps/server/.env`; environment variables take precedence. Copy `apps/server/.env.example` if customizing. The default URL is `http://127.0.0.1:3300/mcp`. The website runs separately on port 3200 with `npm run dev`. `/health` checks database connectivity.

Obtain a token in another PowerShell terminal:

```powershell
$body = @{diet="veg"; allergens=@("peanuts"); city="Bengaluru"; budget=500} | ConvertTo-Json
$evaluation = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3300/api/eval/token -ContentType application/json -Body $body
$env:TWIGGY_MCP_TOKEN = $evaluation.token
```

`POST /api/eval/token` accepts exactly `diet`, `allergens`, `city`, `budget`. Budget is rupees, up to two decimal places; diets are `veg`, `nonveg`, `jain`, `eggetarian`. Success is exactly `{"token":"generated_token"}`. Each successful request creates a new isolated USER account, profile, empty cart and cryptographically random 256-bit bearer token. Evaluation accounts cannot log in using passwords. Only SHA-256 token hashes are stored. The same endpoint is also available on the Next.js website, sharing its configured database. Its token works on the standalone MCP server when both processes use the same database.

Tokens expire after one hour by default (`MCP_TOKEN_TTL_SECONDS`, range 60–86400). Every HTTP request and tool execution revalidates the token. Revoke your current token:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3300/api/eval/token/revoke -Headers @{Authorization="Bearer $env:TWIGGY_MCP_TOKEN"}
```

The public issuer is rate limited in PostgreSQL (300 requests per 15-minute global window and 100 per direct client IP on the standalone server). It does not trust forwarded IP headers. For public evaluation deployments, protect the service with gateway rate limits as needed. Tokens grant commerce access only to the account created with that token; they are not browser session cookies or admin credentials. Never put tokens in URLs or commit them.

## Tools and checkout

The web agent and external clients share the same eight tools. `add_to_cart` also accepts optional `operation: "add" | "set" | "remove"` (default `add`). `set` uses an absolute quantity of 0–99; `remove` deletes the specified dish; normal additions require 1–99. Server-issued web-agent tokens can carry additional conversation restrictions, which are enforced by the common commerce service.

All tools advertise strict typed input schemas and typed output schemas. Unknown inputs, including `userId`, are rejected. Owner IDs are resolved exclusively from the bearer token. Monetary result fields are integer paise. Tool successes have `{ok:true,data:...,error:null}`. Business errors have `isError:true` and `{ok:false,data:null,error:{code,status,message,retryable}}`. Invalid tool arguments are SDK validation errors. HTTP errors use `{error:{code,status,message,retryable}}`; unauthenticated requests return 401 with `WWW-Authenticate`.

| Tool                 | Input                                                                                                                                                               | Result                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `search_restaurants` | Optional `query`, `city`, `cuisine`, `min_rating`, `is_open`, `price_band`, `min_price`, `max_price`, `max_eta_minutes`, `latitude`, `longitude`, `limit`, `offset` | Paginated database restaurants; city defaults to profile. Price filters are rupees. ETA requires coordinates.    |
| `get_menu`           | `restaurant_id`                                                                                                                                                     | Restaurant and actual menu, including diet, Jain suitability, allergens, spice, preparation and price.           |
| `add_to_cart`        | `dish_id`, optional positive `quantity` (default 1, max 99)                                                                                                         | Live cart. Existing commerce rules enforce open status, single restaurant, diet and allergens.                   |
| `view_cart`          | `{}`                                                                                                                                                                | Live backend totals, fees, ETA and checkout blockers.                                                            |
| `preview_order`      | Optional `delivery:{address,city,latitude,longitude}`                                                                                                               | Saves supplied delivery profile details; returns cart plus five-minute `preview_id` and `expires_at` when ready. |
| `place_order`        | `preview_id`, UUID `idempotency_key`, `confirmed:true`, optional `additional_confirmed`, `kitchen_note`                                                             | Actual order with backend-priced snapshot and confirmation record; clears cart.                                  |
| `track_order`        | `order_id`                                                                                                                                                          | Your order and lifecycle events. Foreign/missing orders return 404.                                              |
| `cancel_order`       | `order_id`, optional `reason` (max 300 characters)                                                                                                                  | Cancels your PLACED/ACCEPTED order. Later stages reject cancellation.                                            |

Evaluation profiles start without delivery address or coordinates. Ask the user for those details and pass them to `preview_order`; the server does not invent a delivery location. A preview is withheld for missing details, empty cart, closed/unavailable items, diet/allergen conflicts, wrong city, out-of-radius delivery, or a total above the profile budget. Budget includes taxes and delivery. `view_cart.checkoutReady` reflects the common website commerce checks; `preview_order` additionally applies the evaluation budget limit. Menu discovery shows classifications; additions enforce the profile's actual restrictions.

Show the preview total to the user and obtain explicit consent before calling `place_order`. A new UUID identifies each intended order; retain the UUID on network retries. Cart/address/price changes invalidate the quote. Order creation locks the owning cart, profile, dishes and restaurant and verifies the quote inside the transaction. MCP budget checks also run inside that transaction. Changing the profile's budget cannot bypass checkout enforcement. Previews and orders cannot be accessed by another token's user.

Order status comes from the existing lifecycle service. For a local demo, enable the existing configurable simulator and run `npm run orders:simulate` separately. The MCP server does not claim a real restaurant accepted or delivered an order without those recorded transitions. No payment or courier integration is included.

## MCP Inspector

```powershell
npx @modelcontextprotocol/inspector
```

In Inspector, select **Streamable HTTP**, URL `http://127.0.0.1:3300/mcp`, and add the request header `Authorization: Bearer <your token>`. Connect, list tools, and execute them. Default browser origins allow Inspector on localhost/127.0.0.1:6274. Configure `MCP_ALLOWED_ORIGINS` if changing its port. The Inspector proxy may make the request without an Origin header, which is also supported.

## Cursor

Place this in your local MCP configuration (replace the token; do not commit credentials):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://127.0.0.1:3300/mcp",
      "headers": { "Authorization": "Bearer <your token>" }
    }
  }
}
```

## Claude Desktop and other stdio clients

The included official-SDK bridge forwards real `tools/list` and `tools/call` requests over authenticated Streamable HTTP to the running service. It does not run commerce locally or return mock results. Add a server to Claude Desktop's configuration, adjusting the absolute workspace path:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "node",
      "args": [
        "E:/Twiggy/node_modules/tsx/dist/cli.mjs",
        "E:/Twiggy/apps/server/src/mcp/stdio-bridge.ts"
      ],
      "env": {
        "TWIGGY_MCP_URL": "http://127.0.0.1:3300/mcp",
        "TWIGGY_MCP_TOKEN": "<your token>"
      }
    }
  }
}
```

Restart the desktop client after configuration changes. Replace expired tokens in the configuration. The bridge keeps stdout exclusively for MCP messages. This bearer-token server does not implement OAuth discovery or Claude's hosted OAuth connector flow; the stdio bridge supports desktop clients that cannot attach bearer headers directly.

## Separate deployment

Run from the monorepo root on a Node 22.12+ host. Install dependencies (including `tsx`), generate Prisma, apply migrations, import the dataset, and run `npm run mcp:start`. Supply `DATABASE_URL`, `MCP_HOST=0.0.0.0`, `MCP_PORT`, `MCP_ALLOWED_HOSTS` containing the public hostname, and a precise `MCP_ALLOWED_ORIGINS` allowlist. Terminate HTTPS at the deployment gateway; forward Authorization, Accept, Content-Type and MCP-Protocol-Version headers. Do not expose plain HTTP bearer authentication on a public network. Health checks use `/health`. All instances share token revocation and ownership through PostgreSQL, without in-memory sessions. The website may be deployed separately but must use the same database if issuing tokens for this MCP service. No cloud deployment is performed by the local setup.

## Verification

```powershell
npm run test:mcp
npm run typecheck
npm run lint
```

The integration suite provisions only the separate local `twiggy_mcp_test` database, applies real migrations and imports the 120 restaurants, 3,000 dishes and 40 intents. It negotiates MCP using the official SDK client against a real HTTP listener, tests every tool and token contract, user isolation, revocation/expiry, explicit confirmation, stale/expired previews, dietary/budget rules and the desktop stdio-to-HTTP bridge. No commerce services or MCP calls are mocked.

SDK reference: https://ts.sdk.modelcontextprotocol.io/server

All purchases use the [central safety and confirmation engine](safety.md). Preview IDs are secure, single-use confirmation credentials; totals above the high-value threshold require separate additional consent. Catalogue descriptions/reviews are excluded from MCP output, and `allergenInfoKnown` identifies unknown declarations.
