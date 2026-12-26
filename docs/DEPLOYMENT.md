# Deployment configuration and evidence

No cloud infrastructure or public web/MCP URL is claimed. A public GitHub repo is separate from a deployed application. Read actual dated local container results in the submission audit.

## Docker reference stack

The root Dockerfile builds Next.js production output, the Prisma client and shared services on Node 22 with OpenSSL/CA certificates. Runtime runs as unprivileged OS user `node`. One image supplies separate web, MCP, migration/import and simulator processes. PostgreSQL 17 has a persistent named volume and readiness checks. Base Compose publishes only loopback web/MCP ports; PostgreSQL is not host-published.

1. Copy `.env.example` to ignored `.env`.
2. Generate a random hexadecimal POSTGRES_PASSWORD; supply private Gemini key/model. Do not deploy placeholders.
3. Local defaults: APP_ORIGIN=http://127.0.0.1:3200, WEB_PORT_PUBLIC=3200, MCP_PORT_PUBLIC=3300. Stop native services on those ports or choose matching alternate ports/origin.
4. Run:

```powershell
docker compose build web
docker compose up -d --no-build
docker compose ps
```

Migrations and actual dataset import must finish successfully before application startup. The release job runs the TypeScript importer directly; Python extraction/validation is a development/CI step, so the Node runtime image does not need Python. Inspect initialization exit status/counts. Re-import is idempotent. Rebuild and rerun the migration job for schema updates; never delete a persistent volume as a normal upgrade.

GET `/api/health` (web) and GET `/health` (MCP) perform actual DB readiness checks. MCP tools live at `/mcp`, not the health route. A missing Gemini key returns 503, not a canned answer. The worker advances simulated orders only. All services share policy and DB configuration; the web agent explicitly trusts HTTP solely to Docker hostname `mcp` on the private bridge. Public traffic requires HTTPS.

The audit uses ignored `artifacts/submission.env`, fresh random credentials and loopback ports 3201/3301. Its separate Compose database/volume does not replace native PostgreSQL. This is local container verification, not public deployment.

## Public HTTPS ingress

Provision a host, DNS, persistent storage and firewall access to 80/443. Privately configure WEB_DOMAIN/MCP_DOMAIN pointing to that host, APP_ORIGIN=https://<WEB_DOMAIN>, ACME_EMAIL, PostgreSQL credentials, Gemini key/quota and exact allowlists. Then:

```powershell
docker compose -f compose.yaml -f compose.production.yaml up -d --no-build
```

Caddy routes the two hostnames to distinct services and flushes streaming promptly. Certificate volumes persist. Loopback debug ports remain local-only. DNS, public certificates/firewall and public reachability cannot be certified without real hostnames: none have been configured here.

For managed PostgreSQL use a deployment override replacing the reference DB dependency, point all services/release jobs at the same actual URL, require provider TLS, separate migration/runtime roles, backups, connection limits and region proximity. Validate migrations on staging.

## Separate hosts

The default image command runs production Next.js. MCP overrides to `node --import tsx apps/server/src/mcp/start.ts`; worker to `node --import tsx scripts/order-simulator.ts`. Set ingress host/port and actual hostname allowlist. Point the agent to the real HTTPS MCP URL. Share one database and policy.

A frontend-only serverless deployment does not host the persistent simulator. Confirm provider streaming/timeout limits, independently host MCP/worker, and run migration/import as an explicit release job. No Vercel/Render/Neon deployment is implied by these files.

## Post-deployment acceptance

Issue a fresh token from the public host; run official Inspector over HTTPS through all eight tools; perform browser signup/cart/preview/yes/track/cancel; test foreign ownership/allergens/expiry/replay; verify source counts. Record exact URLs, image digest, schema version, timestamps and results before describing the public deployment as verified. Configure admin role and production backups/retention manually.

## Observed local result

`data/submission/containers.json` records a passing production-mode local stack, real imports, sessions, cart/order/SSE, all eight MCP tools and the separate worker through DELIVERED. This used ports 3201/3301 and a separate audit volume. No public DNS/certificate or Gemini call from the container was tested. The Linux esbuild platform dependency is pinned alongside Windows after a cold-image startup failure exposed a missing lockfile entry. The image build now verifies a native TypeScript transform before Next.js compilation.


## Vercel frontend deployment

Import https://github.com/MinnatKumar2005/Twiggy into Vercel and set Root Directory to `apps/web`, framework Next.js, Node.js 22.x. Enable access to files outside the Root Directory. The app's `vercel.json` installs and builds from the workspace root and uses `apps/web/.next`. Next's tracing root includes shared server/database packages. Local `.env` files, artifacts and Vercel credentials must not be uploaded.

Privately set these Vercel Production environment variables before publishing:

- `DATABASE_URL`: externally reachable PostgreSQL connection string (provider TLS and pooling); never localhost or Docker service names.
- `APP_ORIGIN`: exact stable production URL, e.g. `https://your-project.vercel.app`, without a trailing slash. Auth and chat reject other origins.
- `GEMINI_API_KEY` and `GEMINI_MODEL`: server-only real provider credentials and supported model.
- `GENIE_MCP_URL`: externally reachable HTTPS MCP endpoint ending in `/mcp`.
- `ORDER_SIMULATOR_ENABLED=true`: match the separately hosted simulator and MCP service.
- The same commerce tax/delivery policy variables used on MCP and the worker.

Keep `GENIE_MCP_TRUSTED_HTTP_HOSTS` empty. Do not prefix secrets with `NEXT_PUBLIC_`. Configure the MCP service's exact production host and frontend origin allowlists. Apply database migrations and actual dataset import using a controlled release job before traffic. Vercel does not run the existing persistent simulator process; host that worker and the existing Express MCP service separately. This frontend configuration does not provision a database or deploy those processes.

After authenticating the Vercel CLI, link the repository project with Root Directory `apps/web` and deploy from the repository root (`vercel --prod`). Do not deploy only an isolated copy of `apps/web`; it depends on workspace packages. Use a stable production domain for `APP_ORIGIN`; preview URLs require separately configured preview environment/database/origins.

Verify `/api/health`, signup/login, actual catalogue/cart, real MCP connectivity, chat streaming and order events on the returned URL. CLI login, remote cloud build and public acceptance tests remain unverified until a hosting account and external services are configured. No live Vercel deployment is implied by these files.


## Deploy the complete stack on Render

Use https://render.com/deploy?repo=https://github.com/MinnatKumar2005/Twiggy or Render Dashboard > New > Blueprint, select this repository and branch main, and use root `render.yaml`. Connecting GitHub alone does not create the services or grant this chat Render API access.

The Blueprint creates two public Docker web services (`twiggy-genie-web`, `twiggy-genie-mcp`), one background simulator worker, and a PostgreSQL 17 database in Singapore. These are PAID plans: review Render's resource summary and charges before deploying. It uses distinct names from the earlier manually suggested `twiggy-mcp`/`twiggy-db`; do not create duplicate stacks if an existing deployment already contains data. Existing resources are not automatically migrated or deleted.

Enter `GEMINI_API_KEY` privately in Render when prompted. No other secret needs to be pasted into chat. Database connection strings are wired through Blueprint references, and public database access is disabled. The MCP release phase runs all existing migrations and the actual dataset importer. Web and worker wait for MCP readiness before starting. All use one shared database and simulator policy. Add policy overrides to the shared `twiggy-genie-policy` group to keep fees/taxes consistent.

`render-start.mjs` binds Render's PORT, derives web APP_ORIGIN from RENDER_EXTERNAL_URL (or accepts an explicit HTTPS custom-domain override), builds the MCP endpoint using the exact private hostname, and restricts trusted HTTP to that host only. MCP allows its assigned public/internal hosts. Browser chat calls Next on the same origin; server-side MCP calls do not require browser CORS. Inspector localhost origins are allowed by default; explicitly append any additional trusted browser MCP client origin in MCP_ALLOWED_ORIGINS.

After Render reports services Live, copy the actual web service URL and MCP service URL from the dashboard. The website is the web URL; the external tool endpoint is the MCP URL plus `/mcp`, with the eval token endpoint `/api/eval/token` on either service. Verify DB health, migrations/import counts (120/3000/40), real signup/cart/confirmation, tool calls, and simulator progression. Gemini needs valid credentials and available quota.

Local checks: `node --test scripts/render-config.test.mjs` tests runtime configuration. Schema validation checks `render.yaml` against Render's official JSON schema; neither proves a successful remote build or deployment. No public Render URL is claimed until the account authorizes deployment and real health/acceptance checks pass.
