import { createHash, randomBytes } from "node:crypto";
import * as argon2 from "argon2";
import { db } from "@twiggy/database";
import { z } from "zod";
import { ApiError } from "./errors";

export const sessionCookie =
  process.env.NODE_ENV === "production"
    ? "__Host-twiggy_session"
    : "twiggy_session";
export const SESSION_SECONDS = 60 * 60 * 24 * 7;
const IDLE_MS = 24 * 60 * 60 * 1000;
const hashToken = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const credentials = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(12).max(128),
  })
  .strict();
export const signupSchema = credentials
  .extend({ name: z.string().trim().min(1).max(100) })
  .strict();
const hashOptions = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;
// Equal password-verification work for unknown accounts.
const dummyHash = argon2.hash("not-a-real-account-password", hashOptions);

export async function rateLimit(key: string, limit = 10) {
  // Atomic across processes; database time avoids host-clock drift.
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "AuthRateLimit" ("key", "count", "windowStart")
    VALUES (${hashToken(key)}, 1, NOW())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "AuthRateLimit"."windowStart" < NOW() - INTERVAL '15 minutes' THEN 1 ELSE "AuthRateLimit"."count" + 1 END,
      "windowStart" = CASE WHEN "AuthRateLimit"."windowStart" < NOW() - INTERVAL '15 minutes' THEN NOW() ELSE "AuthRateLimit"."windowStart" END
    RETURNING "count"
  `;
  if (rows[0].count > limit)
    throw new ApiError(429, "Too many attempts. Try again in 15 minutes.");
}
export async function signup(input: unknown) {
  const data = signupSchema.parse(input);
  await rateLimit("authentication:global", 300);
  await rateLimit(`signup:${data.email}`, 5);
  const passwordHash = await argon2.hash(data.password, hashOptions);
  try {
    return await db.user.create({
      data: {
        email: data.email,
        passwordHash,
        profile: { create: { name: data.name } },
        cart: { create: {} },
      },
      select: { id: true },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002")
      throw new ApiError(
        409,
        "Unable to create an account with these details.",
      );
    throw error;
  }
}
export async function login(input: unknown) {
  const data = credentials.parse(input);
  await rateLimit("authentication:global", 300);
  await rateLimit(`login:${data.email}`);
  const user = await db.user.findUnique({ where: { email: data.email } });
  const valid = await argon2.verify(
    user?.passwordLoginEnabled ? user.passwordHash : await dummyHash,
    data.password,
  );
  if (!user || !user.passwordLoginEnabled || !valid)
    throw new ApiError(401, "Email or password is incorrect.");
  return { id: user.id };
}
export async function createSession(userId: string, previousToken?: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
  await db.$transaction(async (tx) => {
    if (previousToken)
      await tx.session.deleteMany({
        where: { tokenHash: hashToken(previousToken) },
      });
    await tx.session.deleteMany({
      where: { userId, expiresAt: { lt: new Date() } },
    });
    await tx.session.create({
      data: { userId, tokenHash: hashToken(token), expiresAt },
    });
  });
  return { token, expiresAt };
}
export async function authenticate(token?: string) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: { select: { id: true, email: true, role: true, profile: true } },
    },
  });
  if (!session) return null;
  if (
    session.expiresAt.getTime() <= Date.now() ||
    session.lastSeenAt.getTime() + IDLE_MS <= Date.now()
  ) {
    await db.session.deleteMany({ where: { tokenHash: session.tokenHash } });
    return null;
  }
  if (session.lastSeenAt.getTime() + 5 * 60 * 1000 < Date.now())
    await db.session.updateMany({
      where: { tokenHash: session.tokenHash },
      data: { lastSeenAt: new Date() },
    });
  return session.user;
}
export async function logout(token?: string) {
  if (token)
    await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}
export type AuthUser = NonNullable<Awaited<ReturnType<typeof authenticate>>>;
