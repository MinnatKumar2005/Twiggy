import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db } from "@twiggy/database";
import { z } from "zod";
import { ApiError } from "../errors";
import { rateLimit } from "../auth";
import { restrictionsSchema, type Restrictions } from "../restrictions";

export const evaluationProfileSchema = z.strictObject({
  diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]),
  allergens: z.array(z.string().trim().toLowerCase().min(1).max(60)).max(25),
  city: z.string().trim().min(1).max(100),
  budget: z
    .number()
    .finite()
    .min(0)
    .max(100000)
    .refine(
      (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-7,
      "Use at most two decimal places",
    ),
});
export const bearerHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export async function issueEvaluationToken(input: unknown) {
  const profile = evaluationProfileSchema.parse(input);
  await rateLimit("eval-token:global", 300);
  const ttl = Number(process.env.MCP_TOKEN_TTL_SECONDS ?? 3600);
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > 86400)
    throw new Error("MCP_TOKEN_TTL_SECONDS must be 60..86400");
  const token = `tg_${randomBytes(32).toString("base64url")}`;
  await db.user.create({
    data: {
      email: `eval-${randomUUID()}@evaluation.invalid`,
      passwordHash: "PASSWORD_LOGIN_DISABLED",
      passwordLoginEnabled: false,
      profile: {
        create: {
          name: "Evaluation user",
          diet: profile.diet,
          allergens: profile.allergens,
          city: profile.city,
          budgetPaise: Math.round(profile.budget * 100),
        },
      },
      cart: { create: {} },
      bearerTokens: {
        create: {
          tokenHash: bearerHash(token),
          expiresAt: new Date(Date.now() + ttl * 1000),
        },
      },
    },
  });
  return { token };
}
export async function authenticateBearer(token: string) {
  if (!/^tg_[A-Za-z0-9_-]{43}$/.test(token))
    throw new ApiError(401, "Invalid bearer token.");
  const record = await db.bearerToken.findUnique({
    where: { tokenHash: bearerHash(token) },
    include: {
      user: { select: { id: true, email: true, role: true, profile: true } },
    },
  });
  if (!record || record.revokedAt || record.expiresAt.getTime() <= Date.now())
    throw new ApiError(401, "Bearer token is invalid, expired or revoked.");
  return {
    ...record.user,
    mcpRestrictions: restrictionsSchema.parse(record.restrictions ?? {}),
  };
}
// Internal use only: bind a short-lived credential to the authenticated website account.
export async function issueUserBearer(
  userId: string,
  restrictions: Restrictions,
) {
  const token = `tg_${randomBytes(32).toString("base64url")}`;
  await db.bearerToken.create({
    data: {
      userId,
      tokenHash: bearerHash(token),
      restrictions: restrictionsSchema.parse(restrictions),
      expiresAt: new Date(Date.now() + 240000),
    },
  });
  return token;
}
export async function retireUserBearer(token: string) {
  await db.bearerToken.updateMany({
    where: { tokenHash: bearerHash(token) },
    data: { revokedAt: new Date() },
  });
}
export async function revokeBearer(token: string) {
  const user = await authenticateBearer(token);
  await db.bearerToken.updateMany({
    where: { tokenHash: bearerHash(token), userId: user.id },
    data: { revokedAt: new Date() },
  });
  return { revoked: true };
}
