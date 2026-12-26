import { config } from "dotenv";
import { z } from "zod";
config({ path: "packages/database/.env", quiet: true });
const email = z.string().trim().toLowerCase().email().parse(process.argv[2]);
const role = z.enum(["ADMIN", "USER"]).parse(process.argv[3]);
const { db } = await import("@twiggy/database");
try {
  const user = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw new Error("Account not found. Create the account through signup first.");
  await db.user.update({ where: { id: user.id }, data: { role } });
  console.log(`Database role updated to ${role}. Existing sessions pick it up on their next request.`);
} finally { await db.$disconnect(); }
