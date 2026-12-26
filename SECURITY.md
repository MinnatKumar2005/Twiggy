# Security

## Implemented and exercised controls

- Argon2id, normalized unique emails, strict input validation and constant-work unknown-account verification.
- Random sessions stored as hashes, idle/absolute expiry, revocation; HttpOnly/SameSite cookies and production Secure `__Host-` prefix. Logout fully navigates to discard private memory.
- Write-Origin/media checks, persistent throttling, owner-scoped queries and composite ownership foreign keys. Frontend IDs never select identity; foreign private IDs return 404.
- Random per-user bearer tokens stored as SHA-256 hashes, expiry/revocation and disabled password login for evaluation accounts. Agent credentials are short-lived, restriction-scoped and retired after turns.
- Exact dietary matrix and allergen aliases. Unknown data fails closed. Profile diet/allergies remain mandatory for remembered orders and model calls.
- Backend integer-paise full totals, tax/delivery fees, budget/radius checks and closed-restaurant restrictions.
- Random expiring confirmations bind owner, exact items/quantities, version/hash and total. Cart edits invalidate them. Atomic consumption, uniqueness and stable idempotency prevent replay/duplicate orders. Above INR 2,000 needs separate additional consent.
- Catalogue instructions/prose/reviews are excluded from model facts. Suspicious labels are sanitized. Current authenticated consent, never catalogue/model text, authorizes a purchase.
- Database role recheck on admin requests; order-derived memory cannot override current restrictions. SSE reauthenticates and closes revoked sessions. Hidden provider thoughts/keys are not public traces.

[Submission audit](docs/SUBMISSION_AUDIT.md) lists unit/integration/adversarial/browser evidence. These tests are not an independent penetration test or a proof against all prompt injections.

## Repository/secrets

Private environment files, caches, database volumes, generated clients and browser traces are ignored. Environment examples contain placeholders. `npm run security:scan` checks current source plus all reachable Git blobs for configured credential values, key/token patterns and private-key blocks, reporting only filenames/hashes. Public CI-only disposable database fixture credentials are intentionally permitted. Browser traces can contain test cookies: never publish them.

Docker excludes env files/Git/caches/artifacts. Inject secrets at runtime, not as build args; never create NEXT_PUBLIC_GEMINI_API_KEY. No default admin/password exists. A local operator deliberately grants the role.

## Production configuration still required

Configure real HTTPS domains/certificates, exact APP_ORIGIN, MCP host/Origin allowlists, Gemini key/quota and PostgreSQL secrets. Compose's reference DB role owns its schema for migrations: use a separate migration owner and least-privilege runtime role on a managed production database. Restrict DB networking, enable provider-required TLS, connection limits, backups/restores, retention and log access. Keep public test-token issuance throttled and monitored.

Internet MCP connections require HTTPS. GENIE_MCP_TRUSTED_HTTP_HOSTS is an explicit exception solely for the isolated Docker bridge's `mcp` hostname, never arbitrary public hosts or frontend input. Do not disable bearer/CORS controls to connect Inspector. Production cookies require secure transport. Web/MCP/worker must share tax/delivery/simulator policy.

Dependency audit describes known npm advisories at execution time, not every OS-image vulnerability. Pin/rebuild container digests through maintenance. Record live deployment negative tests before claiming hosted safety.

## Limits

Gemini can fail on quota/high demand, select poorly, exceed bounded tool steps or misunderstand complex edits. Reports retain those failures. One-question behavior outside explicit ambiguous quantities needs further live quality work. Payments/dispatch/GPS/voice/shared-cart authorization are not implemented. This simulation enforces supplied catalogue declarations; it is not a real-world medical allergy guarantee.

If a credential leaks, rotate/revoke it and remediate reachable history before publication. Removing a working-tree line alone does not revoke a leaked secret.
