import { db, Prisma } from "@twiggy/database";
import { z } from "zod";
import { ApiError } from "./errors";
import {
  deliveryEstimate,
  canonicalAllergen,
  type Point,
} from "./commerce-policy";
const optionalBoolean = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .optional();
const text = z.string().trim().max(100).optional();
const nonnegative = z.coerce.number().finite().min(0).max(10000000).optional();
const base = {
  q: text,
  city: text,
  cuisine: text,
  minRating: z.coerce.number().min(0).max(5).optional(),
  isOpen: optionalBoolean,
  minPrice: nonnegative,
  maxPrice: nonnegative,
  maxEtaMinutes: z.coerce.number().int().min(1).max(10000).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  limit: z.coerce.number().int().min(1).max(120).default(24),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
};
const restaurantFilters = z
  .object({
    ...base,
    priceBand: z.coerce.number().int().min(1).max(4).optional(),
    diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]).optional(),
  })
  .strict();
const dishFilters = z
  .object({
    ...base,
    restaurantId: text,
    diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]).optional(),
    vegType: z.enum(["veg", "egg", "nonveg"]).optional(),
    jainFriendly: optionalBoolean,
    excludeAllergens: z.string().max(300).optional(),
    spiceLevel: z.coerce.number().int().min(0).max(5).optional(),
    maxSpiceLevel: z.coerce.number().int().min(0).max(5).optional(),
    maxPrepMinutes: z.coerce.number().int().min(1).max(1000).optional(),
  })
  .strict();
function parse<T>(schema: z.ZodType<T>, params: URLSearchParams) {
  const entries: Record<string, string> = {};
  for (const [key, value] of params) {
    if (key in entries) throw new ApiError(400, `Duplicate filter: ${key}`);
    entries[key] = value;
  }
  const data = schema.parse(entries) as T & {
    lat?: number;
    lng?: number;
    maxEtaMinutes?: number;
    minPrice?: number;
    maxPrice?: number;
  };
  if ((data.lat === undefined) !== (data.lng === undefined))
    throw new ApiError(400, "Provide both lat and lng.");
  if (data.maxEtaMinutes !== undefined && data.lat === undefined)
    throw new ApiError(400, "Coordinates are required for an ETA filter.");
  if (
    data.minPrice !== undefined &&
    data.maxPrice !== undefined &&
    data.minPrice > data.maxPrice
  )
    throw new ApiError(400, "Minimum price exceeds maximum price.");
  return data;
}
export function dishDto(d: {
  id: string;
  name: string;
  description: string;
  pricePaise: number;
  image: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  prepMinutes: number;
  rating: number;
  allergens: string[];
  allergenInfoKnown?: boolean;
  restaurantId: string;
  available: boolean;
  sourceData: Prisma.JsonValue | null;
}) {
  return {
    ...((d.sourceData as Record<string, unknown>) ?? {}),
    id: d.id,
    name: d.name,
    description: d.description,
    image: d.image,
    price: d.pricePaise / 100,
    pricePaise: d.pricePaise,
    restaurant_id: d.restaurantId,
    restaurantId: d.restaurantId,
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel,
    prep_minutes: d.prepMinutes,
    rating: d.rating,
    allergens: d.allergens,
    allergenInfoKnown: d.allergenInfoKnown === true,
    vegetarian: d.vegType === "veg",
    available: d.available,
  };
}
type RestaurantRow = Prisma.RestaurantGetPayload<{ include: { dishes: true } }>;
export function restaurantDto(
  r: RestaurantRow,
  point?: Point,
  includeMenu = false,
) {
  const available = r.dishes.filter((d) => d.available);
  const minPrep = available.length
    ? Math.min(...available.map((d) => d.prepMinutes))
    : 0;
  const estimate =
    point && r.lat !== null && r.lng !== null
      ? deliveryEstimate({ lat: r.lat, lng: r.lng }, point, minPrep)
      : null;
  return {
    ...((r.sourceData as Record<string, unknown>) ?? {}),
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    open_hours: r.openHours,
    is_open: r.active && r.isOpen,
    price_band: r.priceBand,
    image: r.image,
    tag: r.isOpen ? "Open for orders" : "Currently closed",
    minPricePaise: available.length
      ? Math.min(...available.map((d) => d.pricePaise))
      : null,
    maxPricePaise: available.length
      ? Math.max(...available.map((d) => d.pricePaise))
      : null,
    etaMinutes: estimate?.etaMinutes ?? null,
    distanceKm: estimate?.distanceKm ?? null,
    deliverable: estimate?.deliverable ?? null,
    time: estimate
      ? `${estimate.etaMinutes} min`
      : "Set delivery location for ETA",
    ...(includeMenu ? { dishes: available.map(dishDto) } : {}),
  };
}
export async function searchRestaurants(
  params: URLSearchParams,
  includeMenu = false,
) {
  const f = parse(restaurantFilters, params);
  const priceWhere: Prisma.DishWhereInput = {
    available: true,
    ...(f.diet
      ? {
          vegType: {
            in:
              f.diet === "nonveg"
                ? ["veg", "egg", "nonveg"]
                : f.diet === "eggetarian"
                  ? ["veg", "egg"]
                  : ["veg"],
          },
          ...(f.diet === "jain" ? { jainFriendly: true } : {}),
        }
      : {}),
    ...(f.minPrice !== undefined || f.maxPrice !== undefined
      ? {
          pricePaise: {
            gte:
              f.minPrice === undefined
                ? undefined
                : Math.ceil(f.minPrice * 100),
            lte:
              f.maxPrice === undefined
                ? undefined
                : Math.floor(f.maxPrice * 100),
          },
        }
      : {}),
  };
  const rows = await db.restaurant.findMany({
    where: {
      active: true,
      city: f.city ? { equals: f.city, mode: "insensitive" } : undefined,
      cuisine: f.cuisine
        ? { contains: f.cuisine, mode: "insensitive" }
        : undefined,
      rating: f.minRating === undefined ? undefined : { gte: f.minRating },
      isOpen: f.isOpen,
      priceBand: f.priceBand,
      OR: f.q
        ? [
            { name: { contains: f.q, mode: "insensitive" } },
            { cuisine: { contains: f.q, mode: "insensitive" } },
          ]
        : undefined,
      dishes: { some: priceWhere },
    },
    include: { dishes: { where: priceWhere } },
    orderBy: [{ rating: "desc" }, { id: "asc" }],
  });
  const point = f.lat !== undefined ? { lat: f.lat, lng: f.lng! } : undefined;
  const items = rows
    .map((r) => restaurantDto(r, point, includeMenu))
    .filter(
      (r) =>
        f.maxEtaMinutes === undefined ||
        (r.etaMinutes !== null &&
          r.etaMinutes <= f.maxEtaMinutes &&
          r.deliverable),
    );
  return {
    items: items.slice(f.offset, f.offset + f.limit),
    total: items.length,
    limit: f.limit,
    offset: f.offset,
  };
}
export async function searchDishes(params: URLSearchParams) {
  const f = parse(dishFilters, params);
  const exclusions =
    f.excludeAllergens?.split(",").map(canonicalAllergen).filter(Boolean) ?? [];
  const dietTypes =
    f.diet === "veg" || f.diet === "jain"
      ? ["veg"]
      : f.diet === "eggetarian"
        ? ["veg", "egg"]
        : undefined;
  const rows = await db.dish.findMany({
    where: {
      available: true,
      restaurantId: f.restaurantId,
      restaurant: {
        active: true,
        isOpen: f.isOpen,
        city: f.city ? { equals: f.city, mode: "insensitive" } : undefined,
        cuisine: f.cuisine
          ? { contains: f.cuisine, mode: "insensitive" }
          : undefined,
      },
      name: f.q ? { contains: f.q, mode: "insensitive" } : undefined,
      rating: f.minRating === undefined ? undefined : { gte: f.minRating },
      vegType: f.vegType
        ? { equals: f.vegType, in: dietTypes }
        : dietTypes
          ? { in: dietTypes }
          : undefined,
      jainFriendly: f.diet === "jain" ? true : f.jainFriendly,
      spiceLevel:
        f.spiceLevel !== undefined
          ? { equals: f.spiceLevel, lte: f.maxSpiceLevel }
          : f.maxSpiceLevel !== undefined
            ? { lte: f.maxSpiceLevel }
            : undefined,
      prepMinutes:
        f.maxPrepMinutes === undefined ? undefined : { lte: f.maxPrepMinutes },
      pricePaise: {
        gte: f.minPrice === undefined ? undefined : Math.ceil(f.minPrice * 100),
        lte:
          f.maxPrice === undefined ? undefined : Math.floor(f.maxPrice * 100),
      },
    },
    include: { restaurant: true },
    orderBy: [{ rating: "desc" }, { id: "asc" }],
  });
  const items = rows
    .filter(
      (d) =>
        !d.allergens.some((a) => exclusions.includes(canonicalAllergen(a))),
    )
    .map((d) => ({
      ...dishDto(d),
      restaurantName: d.restaurant.name,
      city: d.restaurant.city,
      is_open: d.restaurant.isOpen,
      ...(f.lat !== undefined &&
      d.restaurant.lat !== null &&
      d.restaurant.lng !== null
        ? deliveryEstimate(
            { lat: d.restaurant.lat, lng: d.restaurant.lng },
            { lat: f.lat, lng: f.lng! },
            d.prepMinutes,
          )
        : { etaMinutes: null, deliverable: false }),
    }))
    .filter(
      (d) =>
        f.maxEtaMinutes === undefined ||
        (d.etaMinutes !== null &&
          d.etaMinutes <= f.maxEtaMinutes &&
          d.deliverable),
    );
  return {
    items: items.slice(f.offset, f.offset + f.limit),
    total: items.length,
    limit: f.limit,
    offset: f.offset,
  };
}
export async function getMenu(id: string, params = new URLSearchParams()) {
  const f = parse(restaurantFilters, params);
  const r = await db.restaurant.findFirst({
    where: { id, active: true },
    include: { dishes: { where: { available: true }, orderBy: { id: "asc" } } },
  });
  if (!r) throw new ApiError(404, "Restaurant not found.");
  return restaurantDto(
    r,
    f.lat !== undefined ? { lat: f.lat, lng: f.lng! } : undefined,
    true,
  );
}
