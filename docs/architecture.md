# Architecture and security

Next.js route handlers host services in `apps/server`. Prisma uses PostgreSQL with a bounded driver-adapter connection pool. `npm run db:generate` regenerates the ignored client. Four committed migrations cover identity, ownership constraints, original dataset columns, lifecycle events and commerce integrity. Use `migrate:dev` for local schema development and `npm run db:migrate` to deploy committed migrations.

## Identity

Emails are trimmed, normalized to lowercase and unique. Passwords require 12–128 characters and use Argon2id with random salts, 19 MiB memory, two iterations and parallelism one. Hashes never leave server code. Unknown accounts receive the same login error and verification work as incorrect passwords.

Signup/login issues a fresh 256-bit opaque token; only its SHA-256 digest is stored. Login revokes the previous browser session. Sessions have seven-day absolute expiry and a 24-hour idle timeout, with activity writes throttled to five-minute intervals. Logout deletes the database session and clears the cookie; other devices retain independent sessions.

Production cookies use `__Host-twiggy_session`, HttpOnly, Secure, SameSite=Lax, Path=/ and no Domain. Local HTTP uses `twiggy_session` without Secure. Production requires HTTPS and the exact APP_ORIGIN. Mutations require that Origin and JSON; cross-site requests, oversized bodies and unknown fields are rejected. Persistent per-email throttles and an aggregate 300-attempt/15-minute throttle protect password operations. Add trusted reverse-proxy per-IP throttling for internet deployment; forwarded IP headers are not trusted by the application.

Profile email is read-only pending verified email changes. Password reset, email verification, MFA and device-management screens are not implemented. Signup always creates USER. Assign ADMIN only through trusted database administration.

## Ownership

The adapter derives AuthUser solely from a validated cookie session. Mutation schemas reject frontend owner IDs and roles. Private queries are scoped to the authenticated user. Resource IDs are selectors, never authorization; foreign orders/conversations/evaluations return the same 404 as missing resources.

Composite `(id,userId)` parent keys and child foreign keys prevent mismatched owners in cart items, order items, confirmations, messages, logs, evaluation results and order-status events. Profiles, sessions, memory and runs reference their user. The service layer and relational constraints enforce isolation; PostgreSQL row-level security is not configured. Database credentials remain server-only.

A lightweight proxy redirects guests before rendering, but cookie presence never authorizes access. Protected layouts and every private API validate the database session. A full navigation after logout clears private browser state; identity changes remount private views. Account initialization gates interactive views to avoid losing in-flight work.

## Commerce

The frontend reads original imported records and server search/quote results. Business pricing, tax, delivery estimates, closed status, dietary restrictions, cancellation rules and order transitions execute in the server package. No frontend IDs, prices, fees or statuses are trusted.

Carts contain one restaurant and serialize mutations/checkout on the owning cart row. Checkout validates both version and quote token, locks catalog rows, rereads eligibility and pricing, creates immutable item/address/pricing/ETA snapshots, records customer consent and clears the cart atomically. Unique `(userId,idempotencyKey)` protects retries. Cancellation and simulator updates use conditional database writes and append lifecycle events in the same transaction.

See [commerce.md](commerce.md) for filters, API payloads, pricing assumptions, source-data preservation and worker configuration. `is_open` is authoritative; opening-hour strings remain metadata. No delivery coordinates are invented. Dataset prompt-injection text is never followed or evaluated.

## Authentication and user data API

All paths start with `/api`.

| Method       | Path                               | Contract                                                |
| ------------ | ---------------------------------- | ------------------------------------------------------- |
| POST         | `/auth/signup`                     | `{name,email,password}`                                 |
| POST         | `/auth/login`                      | `{email,password}`                                      |
| POST         | `/auth/logout`                     | `{}`                                                    |
| GET          | `/auth/session`                    | Public current-user projection or null                  |
| GET / PUT    | `/me`                              | Own profile, complete editable fields without email/IDs |
| GET / POST   | `/conversations`                   | Own conversations; POST `{title}`                       |
| GET / DELETE | `/conversations/:id`               | Own transcript/delete                                   |
| POST         | `/conversations/:id/messages`      | `{content}`, role fixed to USER                         |
| GET / PUT    | `/preferences`                     | Own memory; PUT `{key,value}`                           |
| GET          | `/tool-logs`                       | Own logs, read-only                                     |
| GET          | `/evaluations`, `/evaluations/:id` | Own runs/results, read-only                             |
| GET          | `/admin`                           | ADMIN-only aggregate counts                             |

API responses use no-store. Public catalog endpoints are deliberately unauthenticated; private cart/order/user APIs require a session. AI tools and evaluator workers are not implemented.

## Operations

Use separate migration and least-privilege runtime database roles in production, encrypted database transport and backups. Docker credentials generated here are development-only. The combined integration suite uses real PostgreSQL in `twiggy_auth_test`, with no writes to the development account tables. Test traces may contain test credentials/cookies and are ignored.
