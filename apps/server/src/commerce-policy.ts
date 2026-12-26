import { z } from "zod";
export const canonicalAllergen = (value: string) =>
  ({
    peanuts: "peanut",
    groundnut: "peanut",
    groundnuts: "peanut",
    "peanut oil": "peanut",
    soya: "soy",
    soybeans: "soy",
    tree_nuts: "tree_nut",
    "tree nuts": "tree_nut",
    "tree nut": "tree_nut",
    eggs: "egg",
    dairy: "milk",
  })[value.trim().toLowerCase()] ?? value.trim().toLowerCase();
const envNumber = (name: string, fallback: number, min: number, max: number) =>
  z.coerce
    .number()
    .finite()
    .min(min)
    .max(max)
    .refine(
      (value) => !/BPS$|PAISE$/.test(name) || Number.isInteger(value),
      "Rates in basis points and amounts in paise must be integers.",
    )
    .parse(process.env[name] ?? fallback);
export function commercePolicy() {
  return {
    version: "commerce-v1",
    taxBps: envNumber("COMMERCE_TAX_BPS", 500, 0, 10000),
    deliveryTaxBps: envNumber("DELIVERY_TAX_BPS", 0, 0, 10000),
    baseDeliveryPaise: envNumber("DELIVERY_BASE_PAISE", 2500, 0, 100000),
    includedKm: envNumber("DELIVERY_INCLUDED_KM", 2, 0, 100),
    perKmPaise: envNumber("DELIVERY_PER_KM_PAISE", 800, 0, 100000),
    roadFactor: envNumber("DELIVERY_ROAD_FACTOR", 1.25, 1, 5),
    speedKph: envNumber("DELIVERY_SPEED_KPH", 20, 1, 120),
    maxDistanceKm: envNumber("DELIVERY_MAX_DISTANCE_KM", 25, 0.1, 500),
    simulatorEnabled: process.env.ORDER_SIMULATOR_ENABLED === "true",
    simulatorPollMs: envNumber("ORDER_SIMULATOR_POLL_MS", 5000, 100, 60000),
    stageSeconds: {
      PLACED: envNumber("ORDER_ACCEPT_SECONDS", 10, 1, 86400),
      ACCEPTED: envNumber("ORDER_PREPARE_SECONDS", 15, 1, 86400),
      PREPARING: envNumber("ORDER_DISPATCH_SECONDS", 30, 1, 86400),
      OUT_FOR_DELIVERY: envNumber("ORDER_DELIVER_SECONDS", 45, 1, 86400),
    },
  };
}
export interface Point {
  lat: number;
  lng: number;
}
export function distanceKm(from: Point, to: Point) {
  const radians = (n: number) => (n * Math.PI) / 180;
  const dlat = radians(to.lat - from.lat),
    dlng = radians(to.lng - from.lng);
  const a =
    Math.sin(dlat / 2) ** 2 +
    Math.cos(radians(from.lat)) *
      Math.cos(radians(to.lat)) *
      Math.sin(dlng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}
export function deliveryEstimate(
  from: Point,
  to: Point,
  prepMinutes: number,
  policy = commercePolicy(),
) {
  const travelKm = distanceKm(from, to) * policy.roadFactor;
  const travelMinutes = Math.ceil((travelKm / policy.speedKph) * 60);
  return {
    distanceKm: Math.round(travelKm * 1000) / 1000,
    travelMinutes,
    prepMinutes,
    etaMinutes: prepMinutes + travelMinutes,
    deliverable: travelKm <= policy.maxDistanceKm,
  };
}
export function taxFor(paise: number, bps: number) {
  return Number((BigInt(paise) * BigInt(bps) + BigInt(5000)) / BigInt(10000));
}
export function calculateTotals(
  lines: { unitPricePaise: number; quantity: number }[],
  distance: number,
  policy = commercePolicy(),
) {
  const subtotalPaise = lines.reduce(
    (s, x) => s + x.unitPricePaise * x.quantity,
    0,
  );
  const deliveryFeePaise = lines.length
    ? policy.baseDeliveryPaise +
      Math.ceil(Math.max(0, distance - policy.includedKm)) * policy.perKmPaise
    : 0;
  const foodTaxPaise = taxFor(subtotalPaise, policy.taxBps);
  const deliveryTaxPaise = taxFor(deliveryFeePaise, policy.deliveryTaxBps);
  return {
    subtotalPaise,
    foodTaxPaise,
    deliveryTaxPaise,
    taxPaise: foodTaxPaise + deliveryTaxPaise,
    deliveryFeePaise,
    totalPaise:
      subtotalPaise + foodTaxPaise + deliveryTaxPaise + deliveryFeePaise,
    policy: {
      version: policy.version,
      taxBps: policy.taxBps,
      deliveryTaxBps: policy.deliveryTaxBps,
      baseDeliveryPaise: policy.baseDeliveryPaise,
      includedKm: policy.includedKm,
      perKmPaise: policy.perKmPaise,
    },
  };
}
