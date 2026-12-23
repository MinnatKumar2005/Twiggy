import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const password = randomBytes(24).toString("hex");
const url = `postgresql://twiggy:${password}@127.0.0.1:54329/twiggy?schema=public`;
// Refuse to replace an existing database or its credentials.
const exists = spawnSync(
  "docker",
  ["container", "inspect", "twiggy-postgres"],
  { stdio: "ignore" },
);
if (exists.status === 0)
  throw new Error(
    "twiggy-postgres already exists. Reuse its saved credentials; do not regenerate them.",
  );
const result = spawnSync(
  "docker",
  [
    "run",
    "--name",
    "twiggy-postgres",
    "-e",
    "POSTGRES_USER=twiggy",
    "-e",
    "POSTGRES_DB=twiggy",
    "-e",
    "POSTGRES_PASSWORD",
    "-p",
    "127.0.0.1:54329:5432",
    "-v",
    "twiggy_pgdata:/var/lib/postgresql/data",
    "-d",
    "postgres:17-alpine",
  ],
  { env: { ...process.env, POSTGRES_PASSWORD: password }, stdio: "inherit" },
);
if (result.status !== 0) throw new Error("PostgreSQL container setup failed.");
writeFileSync("packages/database/.env", `DATABASE_URL="${url}"\n`);
writeFileSync(
  "apps/web/.env.local",
  `DATABASE_URL="${url}"\nAPP_ORIGIN="http://localhost:3000"\n`,
);
console.log(
  "Created local PostgreSQL. Credentials saved to ignored environment files.",
);
