# TWIGGY GENIE

Food discovery and ordering for the AccioJob hackathon. Next.js, React, TypeScript, Tailwind, shadcn/ui, Lucide, PostgreSQL and Prisma.

The independent MCP service uses the official TypeScript SDK with Streamable HTTP at `http://127.0.0.1:3300/mcp`. Run `npm run mcp:start`; see [MCP setup, evaluation tokens, eight tools and client configuration](docs/mcp.md). Run `npm run test:mcp` for real PostgreSQL and official-SDK integration tests. The website and MCP service share the commerce layer and database.

Genie's streaming chat uses server-side Google Gemini and an authenticated MCP client connected to that service. Set `GEMINI_API_KEY` in `apps/web/.env.local`; see [Genie configuration, conversation behavior and testing](docs/genie.md). No API key is sent to the browser, and no canned AI reply is substituted when configuration is missing.

All purchases now require a secure, single-use backend confirmation bound to the exact cart. Unknown allergens fail closed, and totals over ₹2,000 need additional explicit consent. See the [central safety engine and checkout contract](docs/safety.md); run `npm run test:safety` for adversarial integration tests.

Orders now have live SSE tracking, history and cancellation; Profile supports favourite restaurants and fulfilled-order memory. The admin dashboard includes real metrics, import reports and MCP gateway audits. See [commerce experience setup and testing](docs/commerce-experience.md), including the simulator worker and server-side admin role setup.

## Local setup

Requires Node.js 22.12+, npm 11, Python 3, Docker Desktop and installed Google Chrome for browser tests.

```sh
npm install
npm run db:setup
npm run db:migrate
npm run data:import
npm run dev
```

The local database already exists in this workspace; resume it with `docker start twiggy-postgres`. `db:setup` creates a new isolated PostgreSQL 17 container on 127.0.0.1:54329 and writes generated credentials to ignored environment files. It refuses to overwrite an existing container. For an existing PostgreSQL server, configure the same DATABASE_URL in `packages/database/.env` and `apps/web/.env.local` and set APP_ORIGIN to the exact web origin.

Use **http://127.0.0.1:3200**. Twiggy uses its own fixed local port because Open WebUI occupies port 3000. There are no default accounts or admin passwords. Sign up, then save your delivery city, address and coordinates in Profile for a delivery quote.

## Original dataset

Imported **120 restaurants, 3,000 dishes and 40 sample intents with zero failures**. All original IDs and fields are preserved. Validation found 430 original `spice_level: 0` values despite the README's 1–5 description; these are retained as reported warnings. The six legacy demo restaurants/eight dishes are inactive, with historical user data preserved.

```sh
npm run data:download
npm run data:extract
npm run data:validate
npm run data:import
```

The archive/extracted files are included under `data/`; downloading is optional when they are already present. Reports: `data/reports/validation.json` and `data/reports/import.json`. Import is atomic and idempotent. Descriptions can contain prompt injection text and are treated only as plain data. Intents are imported for future evaluations; no AI-agent evaluation is claimed.

## Implemented

- Argon2id signup/login, revocable database sessions, protected pages/APIs, CSRF checks and persistent throttling.
- Complete profiles, including diet, allergens, budget, cuisines and explicit delivery coordinates.
- Backend restaurant/dish search with city, cuisine, rating, open status, price, ETA, dietary, Jain, allergen, spice and prep-time filters.
- Real database menus and persistent single-restaurant carts with add/set/remove/clear operations.
- Backend tax/fee totals, distance-based ETA and service-radius checks; closed kitchens cannot receive orders.
- Transactional, idempotent orders with quote freshness checks, immutable pricing/address snapshots, cancellation and lifecycle history.
- Configurable persistent status simulator and frontend polling of real saved states.
- User isolation for carts, orders, conversations, preferences, logs and evaluations, backed by composite ownership foreign keys.

Payments, real dispatch, live GPS, live AI replies and evaluation workers are not implemented. Admin statistics use real database aggregates and clearly label unpaid order value. Food photography is decorative; the original dataset has no image fields.

## Simulator

Set `ORDER_SIMULATOR_ENABLED=true` in `apps/web/.env.local` for both new web orders and the worker, then run:

```sh
npm run orders:simulate
npm run orders:simulate -- --once
```

The worker advances due simulated orders through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Customers can cancel before PREPARING. Configuration and API contracts: [docs/commerce.md](docs/commerce.md).

## Verification

```sh
npm run test:commerce
npm run typecheck
npm run lint
npm run build
npm run format:check
```

`test:commerce`, `test:auth` and `test:e2e` run the same combined suite against a separate local PostgreSQL database named `twiggy_auth_test`, plus a dedicated web server on port 3100. It applies migrations and imports the original dataset without resetting development accounts. Test accounts accumulate only in the test database. The local role needs CREATE DATABASE permission. Ignored traces under `artifacts/` may contain test-only session cookies.

With the development server running, run `npm run test:smoke`. Its default address is `http://127.0.0.1:3200`; SMOKE_BASE_URL can override it.

## Workspace

`apps/web` contains the frontend and Next.js HTTP adapter. `apps/server` implements authentication and commerce services. `packages/database` contains schema, migrations, client and importer. `packages/shared` contains UI contracts. `data`, `scripts` and `docs` hold original assets, tooling and architecture documentation. Server services are hosted by Next.js; no separate API process is required.

Automated agent evaluation and actual execution reports: [EVALUATION.md](EVALUATION.md). Run `npm run evaluate -- --count 25` and open `/evaluations` as an administrator.
