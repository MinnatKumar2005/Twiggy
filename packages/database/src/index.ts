import { PrismaClient } from "./generated/client";
import { PrismaPg } from "@prisma/adapter-pg";
const globalDb = globalThis as unknown as { twiggyDb?: PrismaClient };
export function createDatabase(url: string) {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url, max: 10 }),
  });
}
export const db =
  globalDb.twiggyDb ??
  createDatabase(
    process.env.DATABASE_URL ??
      "postgresql://invalid:invalid@127.0.0.1:5432/unconfigured",
  );
if (process.env.NODE_ENV !== "production") globalDb.twiggyDb = db;
export { Prisma } from "./generated/client";
