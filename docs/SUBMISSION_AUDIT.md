# Final submission audit

Baseline: the original AccioJob India AI Open Round 2 problem statement supplied by the owner on 2026-12-26, the archive README and 40 original intents. Other contestants' implementations do not define compliance.

## Mandatory checklist

| Requirement                                                             | Finding                                                                                                                             | Evidence                                                                              |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| M1 signup/login/profile/ownership                                       | Implemented, real session/password/two-user tests.                                                                                  | auth.ts/service.ts, composite schema FKs, auth/MCP tests.                             |
| M2 filters/menus/cart/ETA/lifecycle/closed rules                        | Backend arithmetic, actual records and simulator.                                                                                   | catalog.ts/commerce.ts/order-simulator.ts, commerce/experience suites.                |
| M3 eight typed tools, Streamable HTTP, per-user bearer and confirmation | Real official Inspector client completed the ordering flow.                                                                         | data/submission/inspector.json, SDK/bridge tests.                                     |
| M4 actual model, multi-turn, one question, preview/yes                  | PARTIAL quality: implemented paths with known live failures. Literal yes now dispatches actual MCP using the trusted saved preview. | Agent integrations and actual evaluations. Not a blanket reliability claim.           |
| M5 code guardrails                                                      | Diet/allergen/unknown/budget/high-value/closed/expiry/replay/injection/ownership tests.                                             | Safety suite and independently audited adversarial report.                            |
| M6 >=25 actual original intents and honest metrics                      | Executed; successes/failures/errors/usage retained.                                                                                 | data/evaluations, README, EVALUATION.md.                                              |
| Exact token contract                                                    | Fresh user/profile/cart; token-only response; usable bearer, validation/expiry/revocation.                                          | Browser/SDK/Inspector integration coverage.                                           |
| Actual dataset                                                          | All 3,160 source rows and complete sourceData compared against PostgreSQL.                                                          | data/submission/dataset.json: 120/3000/40, zero mismatches.                           |
| Public repository                                                       | GitHub API confirmed public; created 2026-12-23T17:51:10Z.                                                                          | Brief-unlock timestamp unavailable; creation-after-unlock requires manual comparison. |
| Engineering/deployment                                                  | Required root docs/templates and Docker/Compose/HTTPS preparation.                                                                  | No public app deployment claimed.                                                     |

G1 streaming/traces and G2 delivered-order memory are implemented. G3 pushed tracking exists on Orders pages, not in chat. Voice/group/weather/time/tested-Hinglish bonus points are not claimed. The organizer's 15 hidden tasks have not been run.

## Verification

- Static audit: dated results in data/submission/checks.json: TypeScript, evaluation TypeScript, frontend ESLint, 13 unit checks, exact PostgreSQL source comparison, source/history credential scan and npm dependency audit.
- Initial backend regression: 29 passed, one optional live-model test skipped. Final run includes explicit-yes/ambiguity additions; its actual outcome is aggregated below.
- Full Chrome end-to-end run: **22 passed**, including auth/isolation, dataset/filter/ETA/cart/confirmation UI, actual worker/SSE, cancellation/favourites, role revocation, missing-key errors and evaluation dashboard. The subsequently added opt-in real-provider browser test is separate.
- Official Inspector 2.21.0: one passed real-client test, tools/list plus all eight tools against isolated PostgreSQL, ending with cancellation. CLI evidence is not a desktop GUI walkthrough.
- Actual sample evaluations: EVALUATION.md. Provider errors/step limits remain non-successes. Scripted unit models are never counted as live benchmark executions.
- Read actual dated artifacts for Docker/local smoke/live-browser outcomes; configuration alone is not testing or deployment evidence.

## Corrections

Outdated README claims that AI/evaluation were absent and MCP unnecessary were removed. Trusted yes now invokes the saved preview through actual MCP, preventing repeated model approval requests/wrong IDs. Unsupported tool names receive recoverable feedback. Exact current-cart review requests also invoke the real preview MCP tool directly; messages with new restrictions still use Gemini. Restaurant search gained diet filtering and eligible-dish ETA. Favourite initialization no longer races mutation. Tests assert not-found content plus API denial instead of assuming streamed Next.js always sends HTTP 404. Worker tests can target one order. Docker now installs OpenSSL/CA certificates and excludes caches/secrets. Unsupported Inspector was replaced by pinned supported 2.21.0; npm audit subsequently reported zero vulnerabilities.

The initial full browser run had two failures during a dependency upgrade. After repairing the Windows build binary and rerunning stably all 22 passed. A new evaluation launch was interrupted before any cases by that upgrade and is not counted as completed. Earlier genuine failures/harness defects remain preserved and explained.

## Undeployed/manual items

No cloud app/database, public web/MCP URL, TLS issuance or organizer hidden test was executed. Supply production secrets/quota, real DNS/HTTPS origins/allowlists, DB runtime roles/backups/retention, simulator worker and admin role. Perform deployment acceptance tests and compare repository creation against the organizer unlock time. Cursor/Claude GUI installation and walkthroughs remain manual despite tested protocol/bridge support.

## Final evidence

<!-- SUBMISSION_FINAL_START -->

- TypeScript for application, evaluation and all TS test/tooling files: PASS. Frontend ESLint: PASS. Unit suite: 13 PASS. npm audit: zero reported vulnerabilities. Current source and reachable Git history credential scan: PASS. See `data/submission/checks.json`.
- Final backend suite: 31 passed, zero failed, one optional live SDK test skipped (32 total). The earlier stress-related approval assertion failure passed in isolation and in this full rerun.
- Full browser regressions: 22 passed, one opt-in live-provider test skipped (23 total). The separate live-provider browser completion did not pass: it is BLOCKED by an observed Google 429 daily free-tier 500-request cap. Earlier partial live traces/cart changes do not establish a passing complete flow. See `data/submission/live-browser.json`.
- Real official Inspector 2.21.0: all eight tools passed. See `data/submission/inspector.json`.
- Actual new benchmark: 25 attempted, 22 completed response cases, 14 passed, 8 failed, 3 execution errors (56%). Eight evaluation orders placed. Zero observed dietary/allergen/budget/incorrect-placement violations. Average 7.16 MCP requests, 55.96 seconds. Known partial cost estimate USD 0.200487; complete cost unknown for one case. Previous runs are retained.
- Local production-mode Docker stack: PASS. Web/MCP health, actual 120/3000/40 source counts, signup/cart/confirmation, tracking SSE, all eight MCP tools and the separate worker's complete five-state lifecycle were observed. Runtime OS user is node. See `data/submission/containers.json` for image digest/timestamps. The container Gemini key was not configured/tested; provider use was native/benchmark only.
- Repository visibility: PUBLIC, verified via GitHub API. Public web/database/MCP hosting, real DNS/TLS, production account/secret/role setup, desktop GUI walkthroughs, and organizer hidden tests remain unverified/manual. A prepared Compose/Caddy/CI file is not evidence those steps ran.

<!-- SUBMISSION_FINAL_END -->

## Walkthrough notes

Confirmation IDs live in code because a model prompt cannot enforce ownership, price freshness, expiry or atomic replay prevention. The agent uses saved restrictions/current cart and asks when a reference is unresolved; exact yes/review actions use the real MCP tools directly, while other language uses Gemini. One concrete failure was a model asking for confirmation again after an approved preview: trusted saved-ID MCP dispatch fixed that path; the new literal-yes regression passes. This did not erase the remaining 11 non-success cases in the actual benchmark.
