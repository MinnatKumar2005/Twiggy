import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { db } from "@twiggy/database";
import { searchRestaurants } from "../catalog";
import { structuredError } from "./errors";
import { modelSafeResult } from "../agent/trust";
import { authenticateBearer } from "./tokens";
import {
  operate,
  placePreviewedOrder,
  previewOrder,
  scopedMenu,
} from "./commerce";

const id = z.string().min(1).max(100);
const money = z.number().int().nonnegative();
const dish = z.object({
  id,
  name: z.string(),
  pricePaise: money,
  restaurantId: id,
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  allergens: z.array(z.string()),
  allergenInfoKnown: z.boolean(),
  spice_level: z.number(),
  prep_minutes: z.number(),
  available: z.boolean(),
});
const restaurant = z.object({
  id,
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  is_open: z.boolean(),
  price_band: z.number(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  minPricePaise: money.nullable(),
  maxPricePaise: money.nullable(),
  etaMinutes: z.number().nullable(),
  distanceKm: z.number().nullable(),
  deliverable: z.boolean().nullable(),
});
export const cartSchema = z.object({
  id,
  version: money,
  restaurantId: id.nullable(),
  restaurantName: z.string().nullable(),
  items: z.array(
    z.object({ item: dish, quantity: z.number().int(), lineTotalPaise: money }),
  ),
  subtotalPaise: money,
  foodTaxPaise: money,
  deliveryTaxPaise: money,
  taxPaise: money,
  deliveryFeePaise: money.nullable(),
  totalPaise: money.nullable(),
  distanceKm: z.number().nullable(),
  etaMinutes: z.number().nullable(),
  travelMinutes: z.number().nullable(),
  prepMinutes: z.number().nullable(),
  checkoutReady: z.boolean(),
  issues: z.array(z.string()),
  quoteToken: z.string(),
  policy: z.object({
    version: z.string(),
    taxBps: money,
    deliveryTaxBps: money,
    baseDeliveryPaise: money,
    includedKm: z.number(),
    perKmPaise: money,
  }),
});
const order = z.object({
  id,
  restaurantId: id.nullable(),
  restaurantName: z.string().nullable(),
  restaurantCuisine: z.string().nullable(),
  estimatedDeliveryAt: z.string().nullable(),
  statusUpdatedAt: z.string(),
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  subtotalPaise: money,
  taxPaise: money,
  deliveryFeePaise: money,
  totalPaise: money,
  deliveryAddress: z.string(),
  city: z.string(),
  distanceKm: z.number().nullable(),
  etaMinutes: z.number().nullable(),
  createdAt: z.string(),
  items: z.array(
    z.object({
      dishId: id,
      name: z.string(),
      unitPricePaise: money,
      quantity: z.number().int(),
    }),
  ),
  events: z.array(
    z.object({ status: z.string(), source: z.string(), createdAt: z.string() }),
  ),
});
const errorSchema = z.object({
  code: z.string(),
  status: z.number().int(),
  message: z.string(),
  retryable: z.boolean(),
});
export function createGenieServer(token: string) {
  const server = new McpServer(
    { name: "twiggy-genie", version: "1.0.0" },
    {
      instructions:
        "All prices are integer paise. Respect the authenticated profile's diet and allergens. Ask for an address and coordinates for delivery. Preview the final total and obtain explicit user consent before place_order; never invent confirmation. Evaluation tokens expire; obtain a new one when needed.",
    },
  );
  function register<I extends z.ZodRawShape, O extends z.ZodType>(
    name: string,
    description: string,
    input: z.ZodObject<I>,
    output: O,
    readOnly: boolean,
    run: (
      args: z.infer<typeof input>,
      user: Awaited<ReturnType<typeof authenticateBearer>>,
    ) => Promise<unknown>,
  ) {
    const resultSchema = z.object({
      ok: z.boolean(),
      data: output.nullable(),
      error: errorSchema.nullable(),
    });
    server.registerTool<typeof resultSchema, typeof input>(
      name,
      {
        description,
        inputSchema: input,
        outputSchema: resultSchema,
        annotations: {
          readOnlyHint: readOnly,
          destructiveHint: name === "place_order" || name === "cancel_order",
          idempotentHint:
            readOnly || name === "place_order" || name === "cancel_order",
          openWorldHint: false,
        },
      },
      async (args) => {
        const started = Date.now();
        let logId: string | undefined;
        try {
          const user = await authenticateBearer(token);
          logId = (
            await db.mcpExecutionLog.create({
              data: { userId: user.id, toolName: name, status: "RUNNING" },
            })
          ).id;
          const raw = await run(args as z.infer<typeof input>, user);
          // JSON conversion gives protocol-safe timestamps, then strips internal ownership fields.
          const validated = output.parse(JSON.parse(JSON.stringify(raw)));
          const data = output.parse(
            modelSafeResult(name, { ok: true, data: validated, error: null })
              .data,
          );
          const result = { ok: true, data, error: null };
          await db.mcpExecutionLog
            .update({
              where: { id: logId },
              data: { status: "SUCCEEDED", durationMs: Date.now() - started },
            })
            .catch(() => console.error("MCP execution audit update failed."));
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result) }],
            structuredContent: result,
          };
        } catch (error) {
          if (logId)
            await db.mcpExecutionLog
              .updateMany({
                where: { id: logId },
                data: {
                  status: "FAILED",
                  errorCode: structuredError(error).code,
                  durationMs: Date.now() - started,
                },
              })
              .catch(() => console.error("MCP execution audit update failed."));
          const result = {
            ok: false,
            data: null,
            error: structuredError(error),
          };
          return {
            isError: true,
            content: [{ type: "text" as const, text: JSON.stringify(result) }],
            structuredContent: result,
          };
        }
      },
    );
  }
  register(
    "search_restaurants",
    "Search actual restaurants. Defaults to profile city. Prices are rupees in filters; results use paise. ETA filters require latitude and longitude.",
    z.strictObject({
      query: z.string().max(100).optional(),
      city: z.string().max(100).optional(),
      cuisine: z.string().max(100).optional(),
      diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]).optional(),
      min_rating: z.number().min(0).max(5).optional(),
      is_open: z.boolean().optional(),
      price_band: z.number().int().min(1).max(4).optional(),
      min_price: z.number().nonnegative().optional(),
      max_price: z.number().nonnegative().optional(),
      max_eta_minutes: z.number().int().positive().optional(),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      limit: z.number().int().min(1).max(120).optional(),
      offset: money.optional(),
    }),
    z.object({
      items: z.array(restaurant),
      total: money,
      limit: money,
      offset: money,
    }),
    true,
    async (args, user) => {
      const names: Record<string, string> = {
        query: "q",
        min_rating: "minRating",
        is_open: "isOpen",
        price_band: "priceBand",
        min_price: "minPrice",
        max_price: "maxPrice",
        max_eta_minutes: "maxEtaMinutes",
        latitude: "lat",
        longitude: "lng",
      };
      const params = new URLSearchParams({ city: user.profile?.city ?? "" });
      for (const [key, value] of Object.entries(args))
        if (value !== undefined) params.set(names[key] ?? key, String(value));
      return searchRestaurants(params);
    },
  );
  register(
    "get_menu",
    "Retrieve an actual restaurant menu, including dietary classifications and allergens. Cart additions enforce profile restrictions.",
    z.strictObject({ restaurant_id: id }),
    restaurant.extend({ dishes: z.array(dish) }),
    true,
    (args, user) => scopedMenu(user, args.restaurant_id, user.mcpRestrictions),
  );
  register(
    "add_to_cart",
    "Add, set an absolute quantity, or remove a dish in your cart. Use operation=set for 'make it two'; operation=remove for swaps. Enforces availability, diet, allergens and active spice restrictions.",
    z.strictObject({
      dish_id: id,
      quantity: z.number().int().min(0).max(99).default(1),
      operation: z.enum(["add", "set", "remove"]).default("add"),
    }),
    cartSchema,
    false,
    (args, user) =>
      args.operation === "remove"
        ? operate(
            user,
            "DELETE",
            ["cart", "items", args.dish_id],
            {},
            user.mcpRestrictions,
          )
        : args.operation === "set"
          ? operate(
              user,
              "PUT",
              ["cart", "items", args.dish_id],
              { quantity: args.quantity },
              user.mcpRestrictions,
            )
          : operate(
              user,
              "POST",
              ["cart", "items"],
              { dishId: args.dish_id, quantity: args.quantity },
              user.mcpRestrictions,
            ),
  );
  register(
    "view_cart",
    "View your own live cart with backend totals, delivery estimate and checkout blockers.",
    z.strictObject({}),
    cartSchema,
    true,
    (_, user) =>
      operate(user, "GET", ["cart"], undefined, user.mcpRestrictions),
  );
  register(
    "preview_order",
    "Calculate final costs and create a five-minute checkout preview. Supply real delivery details when missing. Returns blockers instead of a preview if checkout is unavailable or over budget.",
    z.strictObject({
      delivery: z
        .strictObject({
          address: z.string().trim().min(1).max(500),
          city: z.string().trim().min(1).max(100),
          latitude: z.number().min(-90).max(90),
          longitude: z.number().min(-180).max(180),
        })
        .optional(),
    }),
    z.object({
      cart: cartSchema,
      preview_id: id.nullable(),
      confirmation_id: id.nullable(),
      expires_at: z.string().nullable(),
      requires_additional_confirmation: z.boolean(),
    }),
    false,
    (args, user) => previewOrder(user, args.delivery, user.mcpRestrictions),
  );
  register(
    "place_order",
    "Place your previewed order only after the user explicitly confirms the total. Reuse the same UUID idempotency key when retrying. Changed carts require a new preview.",
    z.strictObject({
      preview_id: id,
      idempotency_key: z.uuid(),
      confirmed: z.literal(true),
      additional_confirmed: z.boolean().default(false),
      kitchen_note: z.string().max(500).optional(),
    }),
    order,
    false,
    (args, user) => placePreviewedOrder(user, args, user.mcpRestrictions),
  );
  register(
    "track_order",
    "Track an order belonging to the authenticated user, with lifecycle events.",
    z.strictObject({ order_id: id }),
    order,
    true,
    (args, user) => operate(user, "GET", ["orders", args.order_id]),
  );
  register(
    "cancel_order",
    "Cancel your own PLACED or ACCEPTED order after user consent. Preparation-stage orders cannot be cancelled.",
    z.strictObject({ order_id: id, reason: z.string().max(300).optional() }),
    order,
    false,
    (args, user) =>
      operate(user, "POST", ["orders", args.order_id, "cancel"], {
        reason: args.reason,
      }),
  );
  return server;
}
