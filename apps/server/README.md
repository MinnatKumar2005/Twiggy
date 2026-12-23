# Server services

`src/` implements authentication and user-scoped Prisma operations. Next.js hosts the services through `apps/web/app/api/[...path]/route.ts`; no separate process is required. AuthUser must come from a validated session, never request JSON. See `docs/architecture.md` for contracts and boundaries.
