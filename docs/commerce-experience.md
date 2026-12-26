# Orders, operations and food memory

## Run the experience

The website runs on `http://127.0.0.1:3200`; MCP runs separately on port 3300. Apply migrations before starting either process:

```powershell
npm install
npm run db:migrate
npm run mcp:start
```

In another terminal run `npm run dev`. For simulated order progression, set `ORDER_SIMULATOR_ENABLED=true` in `apps/web/.env.local` and start a third process:

```powershell
npm run orders:simulate
```

Restart the web and MCP services after changing environment settings. Local MCP startup reads `apps/server/.env`, then falls back to `apps/web/.env.local` and `packages/database/.env`; real process environment variables take precedence. Deployed services should receive the same database URL and commerce/simulator policy settings. The existing stage-delay and polling settings remain configurable. A worker marked `--once` advances due orders once and exits.

Only orders created with simulation enabled are advanced. Existing non-simulated orders retain their actual recorded state. There is no courier, payment or restaurant-acceptance integration: simulated orders and simulated revenue are labelled explicitly.

## Live tracking and history

`/orders` displays order history, active/completed/cancelled filters, full order IDs, frozen restaurant/dish details, complete totals and delivery estimates. History is paginated, with a Load older orders button. `/orders/<order-id>` is a dedicated, owner-protected tracking page for any order, including older orders outside the recent feed.

`GET /api/orders/events` is an authenticated, same-origin SSE feed. It polls committed PostgreSQL state every 1.5 seconds, so transitions made by a separate simulator process or another web instance reach the browser without page reloads. It does not invent status changes in the browser. The feed sends the latest 100 orders plus up to 100 older active orders; `?orderId=<id>` tracks one owned order at any age. `GET /api/orders/history?limit=25&offset=0&status=DELIVERED` supports private pagination/filtering. `GET /api/orders/<id>/tracking` returns a single tracking snapshot.

Connections send complete snapshots on reconnect, include heartbeats, and rotate after 50 seconds. Browser EventSource reconnects automatically. Sessions are revalidated before every refresh; revoked/expired sessions receive a `session_expired` event and the connection closes. Foreign order IDs return 404 before a stream opens. Owner IDs are never accepted as request parameters. All data and totals come from the backend.

The timeline uses recorded lifecycle events: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Cancelled orders show the cancellation reason and skip remaining stages. Restaurant identity/cuisine, dish names, quantities, prices and quoted arrival time are retained as order snapshots. ETA is the original distance/preparation estimate with remaining minutes; when it passes, the UI says the initial ETA has passed instead of inventing a new arrival time. Delivered/cancelled orders stop showing an active ETA. This is not a live GPS map.

Cancellation is explicit in the UI and calls the existing owner-scoped backend operation. Only PLACED/ACCEPTED orders may be cancelled; later stages fail closed. Concurrent simulator/cancellation transitions use conditional updates, and repeated cancellation does not create duplicate events.

## Admin access and dashboard

Both `/admin` and `GET /api/admin` require the current database role ADMIN. The server page checks the authenticated role before rendering; the service re-reads the role on every request. Changing frontend state, forging a request role or retaining an old session cannot grant access. A role revocation takes effect on the next request. There is no public role-change endpoint.

To grant access as a trusted local database operator, create an account through signup, then run:

```powershell
npm run admin:role -- admin@example.com ADMIN
```

Replace the email with the account you intend to administer. Revoke it with the same command and role `USER`. This command requires the configured database credentials; it is not part of the browser application. No admin account is created or promoted automatically.

The dashboard refreshes every 15 seconds and reports actual PostgreSQL data:

- Total registered users (including evaluation profiles), restaurants, dishes and orders.
- Active restaurant/available dish counts alongside all-record totals, including retained inactive legacy rows.
- Active, delivered and cancelled order counts.
- **Simulated revenue:** total value of delivered simulated orders only. This is not collected payment revenue.
- Popular dishes by delivered portions and cuisines by delivered order count; cancelled/unfulfilled orders are excluded.
- Latest 20 orders, latest 20 import reports and latest 100 MCP gateway execution logs.

New dataset imports persist RUNNING/SUCCEEDED/FAILED reports in PostgreSQL in addition to their existing report files. Historical real report files can be copied into the dashboard with `npm run reports:sync`; they are labelled with `historical-file` provenance and are not presented as new imports. Source data, original IDs and counts remain preserved. MCP logs are captured by the actual gateway for both the website agent and external MCP clients. They show owner ID, tool, result, latency and error code; raw credentials, function arguments, confirmation IDs and delivery details are not stored in this operations log. Conversation-specific traces remain private to their owner.

## Favourites and “my usual”

Save a favourite on a restaurant's menu page. Favourite records are owned by the authenticated user and persisted in PostgreSQL. Profile shows favourites and usual orders, including compatibility with current restrictions.

Food memory is derived from the latest 200 **delivered** orders. It groups identical dish/quantity combinations per restaurant, ranks by frequency and recency, and keeps the leading combination for up to 20 restaurants. Explicit favourites help choose a usual when the user does not name a restaurant. Ambiguous ties produce a clarification instead of an arbitrary choice. Cancelled orders are never learned. Historical orders are included by lazy rebuilding; new deliveries refresh the memory from the simulator transaction.

“Order my usual from Meghana's” resolves only against that authenticated user's real fulfilled history. If the restaurant or history is absent, Genie asks for the dish instead of inventing a usual. The original dataset is not supplemented with a fake restaurant to make this example work.

The derived cache is server-managed. Client-writable preference JSON cannot forge order evidence or change derived memory. Memory contains order facts, not a replacement diet/allergy policy. Every lookup checks current availability, current profile, conversation diet/allergens/spice and city. If restrictions now block the usual, Genie explains and retrieves alternatives. Memories cannot rewrite current profile settings.

Genie receives memory as sanitized context and still uses the same eight real MCP tools: search, retrieve the current menu, add the remembered dish IDs/quantities, and obtain a fresh priced preview. Current backend safety checks run again for cart additions and checkout. Price changes use current prices, full budget/ETA checks remain authoritative, and secure explicit order confirmation is always required. Recalling a usual never places a purchase automatically.

## Verification

```powershell
npm run test:experience
npm run test:auth
npm run test:safety
npm run test:mcp
npm run test:agent
npm run typecheck
npm run lint
npm run build
```

Experience integration tests use actual PostgreSQL records, the real MCP HTTP service and production simulator/memory services. Browser tests launch a separate simulator worker and verify that all lifecycle transitions arrive over SSE without reload, stream access/revocation, cancellation, favourites, admin authorization and mobile layout. The language model alone is scripted for deterministic “my usual” tests; commerce/MCP calls and safety decisions are real. Live Gemini quality checks require an API key.
