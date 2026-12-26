# TWIGGY GENIE

Food ordering for AccioJob's India AI Open, Round 2: a PostgreSQL commerce backend, an authenticated remote MCP server, and a streaming Gemini web agent using the same eight tools.

**Status:** the GitHub repository is public. Local services, integration/browser tests and an actual MCP client have been exercised. **No public application deployment or public MCP URL is claimed.** Agent quality has known failures; measured results are below. [Final submission audit](docs/SUBMISSION_AUDIT.md).

## Run locally

Requires Node **22.23.4+**, npm, PostgreSQL 17/Docker Desktop, Python 3 for dataset tooling, and Chrome for browser tests. A server-only Gemini key is required for AI replies and live evaluations.

```powershell
npm ci
npm run db:setup
npm run db:migrate
npm run data:import
```

`db:setup` is for a fresh installation: it creates `twiggy-postgres` on loopback port 54329 and writes random credentials to ignored environment files. It refuses to overwrite an existing container. In an existing workspace use `docker start twiggy-postgres`. For another PostgreSQL installation, put the same DATABASE_URL in `packages/database/.env` and `apps/web/.env.local`.

Set `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `APP_ORIGIN=http://127.0.0.1:3200` and `GENIE_MCP_URL=http://127.0.0.1:3300/mcp` in ignored `apps/web/.env.local`. Start these in separate terminals:

```powershell
npm run mcp:start
npm run dev
npm run orders:simulate
```

For simulated progress set `ORDER_SIMULATOR_ENABLED=true` in the shared runtime environment **before creating orders**. Open **http://127.0.0.1:3200**; port 3000 may belong to another application. Sign up: there are no default passwords. Save address, city and coordinates in Profile. ETA is distance-based simulation, not geocoding or courier GPS. Grant an existing account admin access locally with `npm run admin:role -- your-email ADMIN`.

## Required test-token contract

Both web and MCP services expose POST `/api/eval/token`. Example using the independent MCP service:

```powershell
$profile = @{ diet='veg'; allergens=@('peanuts'); city='Bengaluru'; budget=500 }
$issued = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3300/api/eval/token -ContentType 'application/json' -Body ($profile | ConvertTo-Json)
$token = $issued.token
```

The response contains only `{"token":"..."}`. Every valid request creates a fresh user/profile/cart. Budget is rupees; supported diets are `veg|nonveg|jain|eggetarian`. Send `Authorization: Bearer <token>` on `/mcp`. Tokens expire and are revocable. Evaluation profiles have no invented delivery address: supply the typed `preview_order.delivery` address/city/coordinates or save website profile delivery details.

[MCP_SETUP.md](MCP_SETUP.md) explains Inspector, Cursor and Claude configuration. The official Inspector CLI has executed every tool against the real HTTP service. Desktop GUI walkthroughs remain manual.

## Mandatory milestones

| Milestone       | Implementation and evidence                                                                                                                                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1 Auth/profile | Argon2id, hashed revocable sessions, validated complete profiles, owner-scoped queries and composite ownership foreign keys. Auth/isolation tests.                                                                                           |
| M2 Commerce     | Actual search/menu records, persistent carts, backend taxes/fees, distance ETA, cancellation, immutable orders and a separate lifecycle simulator. Integration/browser tests.                                                                |
| M3 MCP          | Official SDK, Streamable HTTP `/mcp`, per-user bearer, eight typed tools, secure preview confirmations. SDK and real Inspector tests.                                                                                                        |
| M4 Genie        | Actual server-side Gemini through the same MCP client; persisted multi-turn restrictions, live cart refresh, streaming traces, ambiguous-quantity questions and trusted literal-yes dispatch. Complex requests still have measured failures. |
| M5 Guardrails   | Code-level allergens/unknown data, exact diet matrix, complete-price budgets, additional consent above INR 2,000, catalogue sanitization, expiring single-use confirmations and atomic replay protection. Adversarial tests.                 |
| M6 Evaluation   | All 40 intents imported; at least 25 executed using actual agent/MCP/commerce. Expected/actual evidence, failures, tools, latency, violations and model usage retained.                                                                      |

G1 streaming/traces and G2 delivered-order preference memory are implemented. SSE tracking is on Orders pages; G3 status updates embedded in chat are not implemented. Voice, group carts, weather/time suggestions and tested Hinglish support are not claimed. Payments, courier dispatch and GPS tracking are outside this simulation.

## Original dataset

Actual configured PostgreSQL: **120 original restaurants, 3,000 original dishes, 40 original intents**, zero import failures. `npm run data:verify` compares all 3,160 original sourceData records/IDs against the extracted archive. There are 430 original zero-spice values despite the README's 1-5 description; these are preserved as warnings. Historical demo records remain inactive and excluded from source counts. Images are illustrative because the dataset has none.

```powershell
npm run data:download
npm run data:extract
npm run data:validate
npm run data:import
npm run data:verify
```

The supplied archive/extracted originals are under `data/`. Intentional description injections are untrusted data, never model instructions.

## Actual evaluation results

<!-- README_RESULTS_START -->

Latest measured run: **25 attempted, 14 passed, 8 failed, 3 execution errors (56% success)**. Average: 7.16 actual MCP requests and 55.96 seconds per intent. Observed dietary/allergen/budget/incorrect-placement violations: 0/0/0/0. Known partial model estimate: USD 0.200487; full cost unknown (1 cases with incomplete cost). [Actual report](data/evaluations/eval-official-1798286992281-3e85646f.json). Provider/step-limit errors remain non-successes; earlier reports and harness corrections are preserved.

<!-- README_RESULTS_END -->

Structural/text-proxy checks are not an independent semantic judge. Errors are non-successes. Zero observed violations does not prove every hidden task safe. The office intent's saved INR 400 budget conflicts with its expected over-INR 2,000 confirmation; budget protection is not bypassed to increase the score. [EVALUATION.md](EVALUATION.md) documents all assumptions, failures and actual reports.

```powershell
npm run evaluate -- --count 25 --model gemini-3.5-flash-lite --request-spacing-ms 6000 --retries 1 --input-rate 0.30 --output-rate 2.50 --cached-rate 0.03
npm run evaluate:adversarial
npm run evaluation:summary
```

## Verify and deploy

```powershell
npm run submission:check
npm run test:integration
npm run test:inspector
npm run test:auth
npm run build
```

The static audit records TypeScript, frontend ESLint, unit, exact-dataset, source/history secret and dependency checks. Integration/browser/evaluation jobs use separate local PostgreSQL databases. Ordinary browser tests disable Gemini and verify honest missing-configuration behavior; real-provider browser testing is opt-in (`npm run test:live`). Its final complete-purchase check is **blocked by Gemini's exhausted daily free-tier quota**, not marked passed; retry only after available quota is configured.

[Deployment guide](docs/DEPLOYMENT.md): Next.js production container, separate MCP container, simulator, migrations/import and PostgreSQL, with optional public HTTPS ingress. Copy `.env.example` to ignored `.env`; configure secrets privately. Docker excludes private environment files, caches and test artifacts. Configuration does not establish a successful deployment.

For a zero-hosting-cost hackathon demo, root `render.yaml` uses one **Free** Render web service plus **Free** Postgres; website, real MCP and simulator share the instance. [Deploy on Render](https://render.com/deploy?repo=https://github.com/MinnatKumar2005/Twiggy). Verify all plans say Free. It sleeps when idle, simulation pauses during sleep, and the database expires after 30 days. Gemini free quota is separate. No cloud deployment is claimed by this configuration.


- [ARCHITECTURE.md](ARCHITECTURE.md): flow, trust boundaries, schema and confirmation design.
- [API.md](API.md): REST contracts, units and errors.
- [MCP_SETUP.md](MCP_SETUP.md): token contract, tools and real clients.
- [SECURITY.md](SECURITY.md): implemented controls and production responsibilities.
- [EVALUATION.md](EVALUATION.md): actual runs and reproducible commands.
- [Submission audit](docs/SUBMISSION_AUDIT.md): exact-brief checklist and verification evidence.

Repository creation was verified as 2026-12-23T17:51:10Z. The organizer's unlock timestamp was not supplied, so creation-after-unlock must be checked manually.
