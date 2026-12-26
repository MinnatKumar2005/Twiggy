import { db, Prisma } from "@twiggy/database";
import { z } from "zod";
import { ApiError } from "./errors";
import { commerceOperation } from "./commerce";
import type { AuthUser } from "./auth";
import { evaluationQuery } from "./evaluation/queries";
import { adminOverview } from "./admin";
import { preferenceSummary } from "./memory";

const labels = z.array(z.string().trim().min(1).max(60)).max(25);
const profileSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    phone: z
      .string()
      .trim()
      .max(25)
      .regex(/^[+\d\s()-]*$/),
    deliveryAddress: z.string().trim().max(500),
    city: z.string().trim().max(100),
    latitude: z.number().min(-90).max(90).nullable().default(null),
    longitude: z.number().min(-180).max(180).nullable().default(null),
    diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]),
    allergens: labels,
    budgetPaise: z.number().int().min(0).max(10000000),
    preferredCuisines: labels,
  })
  .strict()
  .refine((data) => (data.latitude === null) === (data.longitude === null), {
    message: "Provide both delivery coordinates or leave both empty.",
  });
const messageSchema = z
  .object({ content: z.string().trim().min(1).max(8000) })
  .strict();
export const publicUser = (user: AuthUser) => ({
  id: user.id,
  email: user.email,
  role: user.role,
  profile: user.profile,
});

// Only the HTTP adapter constructs AuthUser from a validated session.
export async function userOperation(
  user: AuthUser,
  method: string,
  path: string[],
  input?: unknown,
) {
  const commerce = await commerceOperation(user, method, path, input);
  if (commerce.handled) return commerce.data;
  const [resource, resourceId, child] = path;
  if (resource === "favourites") {
    if (method === "GET" && path.length === 1)
      return db.favouriteRestaurant.findMany({
        where: { userId: user.id },
        include: {
          restaurant: {
            select: {
              id: true,
              name: true,
              cuisine: true,
              city: true,
              active: true,
              isOpen: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });
    if (method === "POST" && path.length === 1) {
      const { restaurantId } = z
        .strictObject({ restaurantId: z.string().min(1).max(100) })
        .parse(input);
      if (
        !(await db.restaurant.findFirst({
          where: { id: restaurantId, active: true },
        }))
      )
        throw new ApiError(404, "Restaurant not found.");
      return db.favouriteRestaurant.upsert({
        where: { userId_restaurantId: { userId: user.id, restaurantId } },
        create: { userId: user.id, restaurantId },
        update: {},
      });
    }
    if (method === "DELETE" && path.length === 2) {
      z.strictObject({}).parse(input);
      await db.favouriteRestaurant.deleteMany({
        where: { userId: user.id, restaurantId: resourceId },
      });
      return { removed: true };
    }
  }
  if (
    resource === "preferences" &&
    resourceId === "summary" &&
    path.length === 2 &&
    method === "GET"
  )
    return preferenceSummary(user.id);
  if (resource === "me" && path.length === 1) {
    if (method === "GET") return publicUser(user);
    if (method === "PUT") {
      const data = profileSchema.parse(input);
      const profile = await db.userProfile.update({
        where: { userId: user.id },
        data,
      });
      return { ...publicUser(user), profile };
    }
  }
  if (resource === "conversations") {
    if (path.length === 1 && method === "GET")
      return db.conversation.findMany({
        where: { userId: user.id },
        orderBy: { updatedAt: "desc" },
        take: 100,
      });
    if (path.length === 1 && method === "POST") {
      const data = z
        .object({ title: z.string().trim().min(1).max(100) })
        .strict()
        .parse(input);
      return db.conversation.create({ data: { ...data, userId: user.id } });
    }
    const owned = await db.conversation.findFirst({
      where: { id: resourceId, userId: user.id },
    });
    if (!owned) throw new ApiError(404, "Conversation not found.");
    if (path.length === 2 && method === "GET")
      return db.conversation.findFirst({
        where: { id: resourceId, userId: user.id },
        include: {
          messages: { orderBy: { createdAt: "asc" }, take: 500 },
          toolLogs: { orderBy: { createdAt: "asc" }, take: 500 },
        },
      });
    if (path.length === 2 && method === "DELETE") {
      await db.conversation.deleteMany({
        where: { id: resourceId, userId: user.id },
      });
      return { ok: true };
    }
    if (path.length === 3 && child === "messages" && method === "POST") {
      const { content } = messageSchema.parse(input);
      return db.$transaction(async (tx) => {
        await tx.conversation.update({
          where: { id_userId: { id: resourceId, userId: user.id } },
          data: { updatedAt: new Date() },
        });
        return tx.message.create({
          data: {
            content,
            role: "USER",
            conversationId: resourceId,
            userId: user.id,
          },
        });
      });
    }
  }
  if (resource === "preferences" && path.length === 1) {
    if (method === "GET")
      return db.userPreferenceMemory.findMany({
        where: { userId: user.id, NOT: { key: { startsWith: "derived:" } } },
      });
    if (method === "PUT") {
      const data = z
        .object({ key: z.string().min(1).max(80), value: z.json() })
        .strict()
        .parse(input);
      if (data.key.startsWith("derived:"))
        throw new ApiError(
          403,
          "Order-derived preference memory is managed by the server.",
        );
      return db.userPreferenceMemory.upsert({
        where: { userId_key: { userId: user.id, key: data.key } },
        create: {
          userId: user.id,
          key: data.key,
          value:
            data.value === null
              ? Prisma.JsonNull
              : (data.value as Prisma.InputJsonValue),
        },
        update: {
          value:
            data.value === null
              ? Prisma.JsonNull
              : (data.value as Prisma.InputJsonValue),
        },
      });
    }
  }
  if (resource === "tool-logs" && path.length === 1 && method === "GET")
    return db.toolExecutionLog.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  if (resource === "evaluations" && method === "GET") {
    if (path.length === 1)
      return db.evaluationRun.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
    if (path.length === 2) {
      const run = await db.evaluationRun.findFirst({
        where: { id: resourceId, userId: user.id },
        include: { results: true },
      });
      if (!run) throw new ApiError(404, "Evaluation not found.");
      return run;
    }
  }
  if (
    resource === "admin" &&
    resourceId === "evaluations" &&
    method === "GET" &&
    (path.length === 2 || path.length === 3)
  )
    return evaluationQuery(user, path[2]);
  if (resource === "admin" && path.length === 1 && method === "GET") {
    return adminOverview(user);
  }
  throw new ApiError(404, "Endpoint not found.");
}
