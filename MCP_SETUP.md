# MCP setup

The official TypeScript SDK serves real **Streamable HTTP** at `/mcp`, independently from Next.js. Native URL: `http://127.0.0.1:3300/mcp`. Stateless POST responses are supported. GET/DELETE return 405; persistent server-initiated MCP streams are unnecessary for these tools.

## Server/token

Configure the same DATABASE_URL for web and MCP, migrate/import, then `npm run mcp:start`. MCP_HOST defaults to loopback; containers bind internally to `0.0.0.0` behind HTTPS/host allowlists. GET `/health` checks PostgreSQL.

POST `http://127.0.0.1:3300/api/eval/token`:

```json
{ "diet": "veg", "allergens": ["peanuts"], "city": "Bengaluru", "budget": 500 }
```

Response: only `{"token":"..."}`. A fresh disabled-password user/profile/cart is created. Add `Authorization: Bearer <token>` to every MCP request. Default expiry is one hour; POST `/api/eval/token/revoke` with that bearer revokes it. No address is invented: provide the typed `preview_order.delivery` location for simulated checkout.

## Eight tools

| Tool               | Essential input                                                                                                             | Output data                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| search_restaurants | optional `city,query,cuisine,diet,min_rating,is_open,min_price,max_price,max_eta_minutes,latitude,longitude,limit,offset`   | paginated restaurant facts/ETA                           |
| get_menu           | `restaurant_id`                                                                                                             | restaurant and dietary/allergen-labelled menu            |
| add_to_cart        | `dish_id,quantity,operation?` (`add                                                                                         | set                                                      | remove`) | actual cart quote |
| view_cart          | `{}`                                                                                                                        | quote/issues/items                                       |
| preview_order      | optional `delivery:{address,city,latitude,longitude}`                                                                       | cart, confirmation_id/preview_id, expiry/high-value flag |
| place_order        | `preview_id` containing returned confirmation ID, UUID `idempotency_key`, `confirmed:true`, optional `additional_confirmed` | owned order snapshot                                     |
| track_order        | `order_id`                                                                                                                  | owned status/ETA/items/events                            |
| cancel_order       | `order_id,reason?`                                                                                                          | owned cancelled order                                    |

Discover exact typed input/output schemas with tools/list. Every tool returns `{ok,data,error}` plus SDK text content. Filters use rupees; output `*Paise` amounts are integer paise. 'Make it two' means operation=set, quantity=2. A blocked preview is never authorization; additional consent cannot authorize an over-budget cart.

## Official Inspector

Pinned Inspector 2.21.0 requires Node 22.23.4+:

```powershell
npm run test:inspector
npx @modelcontextprotocol/inspector@2.21.0 --cli http://127.0.0.1:3300/mcp --transport http --method tools/list --header "Authorization: Bearer YOUR_TEMPORARY_TOKEN"
```

The reproducible test launches the production HTTP MCP app, obtains a fresh actual token, and executes all eight tools using the **official Inspector CLI**, ending in cancellation. It uses isolated PostgreSQL. [Actual report](data/submission/inspector.json). Temporary credential config is ignored, deleted and revoked. `npm run test:mcp` separately checks official SDK negotiation/auth/replay/ownership and the stdio bridge.

For the browser UI launch `npx @modelcontextprotocol/inspector@2.21.0 --web`, select Streamable HTTP, enter URL/Authorization header and allow the actual Inspector origin if needed. The GUI walkthrough is manual; CLI evidence does not claim it ran.

## Cursor

Use a private client configuration, never a committed bearer:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://127.0.0.1:3300/mcp",
      "headers": { "Authorization": "Bearer YOUR_TEMPORARY_TOKEN" }
    }
  }
}
```

For remote hosting use the real HTTPS MCP URL, not the web page or an example domain. Client GUI versions/configuration remain manual checks.

## Claude Desktop bridge

For clients launching stdio, use the real SDK-to-HTTP bridge with an absolute checkout/loader path and private environment:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "node",
      "args": [
        "--import",
        "file:///E:/Twiggy/node_modules/tsx/dist/loader.mjs",
        "E:/Twiggy/apps/server/src/mcp/stdio-bridge.ts"
      ],
      "env": {
        "TWIGGY_MCP_URL": "http://127.0.0.1:3300/mcp",
        "TWIGGY_MCP_TOKEN": "YOUR_TEMPORARY_TOKEN"
      }
    }
  }
}
```

Adjust paths for the actual checkout. The bridge forwards real tools/list and tools/call; it does not implement substitute commerce. Its integration test is automated. Installing/restarting Claude and making a GUI request remains manual. More details: [docs/mcp.md](docs/mcp.md).

## Hosting

Use [deployment instructions](docs/DEPLOYMENT.md): real DNS/TLS, exact app/Inspector origins, MCP host allowlist and one shared database. Public endpoint reachability and the organizer's 15 hidden tasks have not been verified. Do not submit an invented deployment URL.
