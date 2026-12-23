# PostgreSQL and Prisma

Schema and committed migrations define users, ownership, original catalog fields, intents and order lifecycle history. Root postinstall generates the ignored Prisma client. The importer in `src/import-dataset.ts` verifies validation-report digests, atomically upserts original records and retires legacy demo items without deleting users or orders.

Run `npm run db:migrate` then `npm run data:import` from the root. DATABASE_URL lives in this workspace's ignored `.env`. To create a migration: `npm run migrate:dev --workspace @twiggy/database -- --name description`. Reimport is idempotent and restores source catalog fields, including original open flags. No accounts or default passwords are seeded.
