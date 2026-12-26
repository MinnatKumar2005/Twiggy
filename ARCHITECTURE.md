# Architecture

The model chooses food/tools; commerce code owns authorization, safety, arithmetic and confirmation.

```mermaid
flowchart LR
  Browser -->|cookie / REST / SSE| Web[Next.js adapters]
  Web --> Agent[Server-side Gemini agent]
  Agent -->|official MCP client / scoped bearer| MCP[Independent Streamable HTTP /mcp]
  External[Inspector / Cursor / Claude] -->|per-user bearer| MCP
  Web --> Commerce[Shared commerce and safety]
  MCP --> Commerce
  Commerce --> DB[(PostgreSQL / Prisma)]
  Worker[Order simulator] --> DB
```

## Boundaries and data

`apps/web` contains React/Tailwind/shadcn UI, cookie HTTP adapters, protected pages and streaming. `apps/server` implements auth, catalogue, commerce, safety, memory, admin, MCP and agent orchestration. `packages/database` owns Prisma schema/migrations/client/importer; `packages/shared` holds UI contracts. `scripts`, `data` and `docs` contain tooling, original inputs and actual reports.

The web agent imports the official MCP Client and Google SDK, not commerce mutations. It discovers eight schemas and sends actual function results to Gemini. MCP and REST adapters call the same commerce services, so price/policy calculations cannot diverge by interface.

Users/profiles, hashed sessions/bearers, carts/items, orders/items/confirmations/previews, conversations/messages/tool logs, preference memory, evaluations/results and favourites have owner relations. Composite foreign keys bind children to the same authenticated owner. Restaurants/dishes retain original identifiers and full sourceData beside normalized fields. DatasetImportReport and McpExecutionLog retain operational evidence.

Identity is derived from a validated session or bearer, never a frontend owner ID. Private reads/mutations scope the authenticated owner. Admin APIs re-read the current database role. Public catalogue data does not imply public carts/orders.

## Confirmation transaction

1. An authenticated user requests a real cart change.
2. Preview locks cart/profile/catalogue state, validates full totals/restrictions and creates a random five-minute confirmation ID bound to owner, exact quantities, cart version, quote hash and total.
3. The UI shows the priced preview and waits for explicit consent. The agent accepts only current authenticated approval or literal yes bound to its saved preview.
4. Purchase rechecks live state and conditionally consumes the ID atomically; amounts over INR 2,000 require separate additional consent. Profile budget is still mandatory.
5. Unique source-confirmation constraints, a stable idempotency key and cart invalidation triggers prevent replay/duplicates and stale-cart checkout.

On approved turns the application dispatches `place_order` through the real MCP client using the saved ID. It does not ask Gemini to invent/copy an ID. All policy checks still occur in commerce code. Success text is derived from actual tool output.

## Conversations and trust

Per-user leases prevent concurrent turns. Persisted context includes public messages, structured tool results, active restrictions, focus dish and preview. Saved diet/allergies remain mandatory even when a model attempts to weaken them. Untrusted catalogue prose/reviews/instructions are discarded before model exposure; typed facts/sanitized labels cross the boundary. Hidden provider thoughts/signatures never enter public traces.

Explicit empty-cart ambiguous quantity edits ask one concise question. Other interpretation/tool selection uses Gemini. Unsupported names receive structured feedback. The model can still make poor selections or exceed the bounded step limit; evaluations retain those failures.

## Runtime

Native web listens on 3200, MCP on 3300. Production containers expose internal services through allowlisted HTTPS ingress. Web/MCP/worker share a database and policy configuration. The worker advances simulated orders only. Tracking SSE polls authoritative rows, revalidates sessions and rotates connections; it is not GPS tracking or an event-broker service.

Docker's private bridge can explicitly trust HTTP to hostname `mcp`; Internet-facing MCP URLs require HTTPS. Do not allow arbitrary public HTTP hosts. The evaluation runner provisions only local `twiggy_eval`, gives each intent a fresh API-issued user, and runs the production HTTP MCP app on a temporary loopback port. Sanitized metrics are published without copying evaluation orders into customer history.
