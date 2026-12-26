import { test, expect, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { db } from "../../packages/database/src";
import { runSimulatorTick } from "../../apps/server/src/order-simulator";
import {
  calculateTotals,
  deliveryEstimate,
  commercePolicy,
} from "../../apps/server/src/commerce-policy";
const origin = "http://localhost:3100";
const headers = { Origin: origin };
const profile = {
  name: "Commerce Explorer",
  phone: "+919876543210",
  deliveryAddress: "At restaurant coordinates",
  city: "Bengaluru",
  latitude: 13.04221,
  longitude: 77.61355,
  diet: "nonveg",
  allergens: [],
  budgetPaise: 1000000,
  preferredCuisines: [],
};
async function account(
  api: APIRequestContext,
  overrides: Record<string, unknown> = {},
) {
  const email = `commerce-${randomUUID()}@example.com`;
  expect(
    (
      await api.post("/api/auth/signup", {
        headers,
        data: {
          email,
          password: "Long-commerce-test-password!",
          name: "Commerce Explorer",
        },
      })
    ).status(),
  ).toBe(201);
  expect(
    (
      await api.put("/api/me", { headers, data: { ...profile, ...overrides } })
    ).status(),
  ).toBe(200);
  return email;
}
async function add(api: APIRequestContext, dishId = "D0001", quantity = 1) {
  const response = await api.post("/api/cart/items", {
    headers,
    data: { dishId, quantity },
  });
  expect(response.status()).toBe(200);
  return response.json();
}
async function order(api: APIRequestContext) {
  const quote = await (await api.get("/api/cart")).json();
  const preview = await (
    await api.post("/api/orders/preview", { headers, data: {} })
  ).json();
  const body = {
    idempotencyKey: randomUUID(),
    confirmationId: preview.preview_id,
    confirmed: true,
    additionalConfirmed: preview.requires_additional_confirmation,
  };
  const response = await api.post("/api/orders", { headers, data: body });
  expect(response.status()).toBe(200);
  return { record: await response.json(), body, quote };
}
test.afterAll(async () => db.$disconnect());

test("original dataset counts, identifiers, fields and zero-spice anomalies are preserved", async () => {
  expect(
    await db.restaurant.count({ where: { datasetVersion: "twiggy_genie_v1" } }),
  ).toBe(120);
  expect(
    await db.dish.count({ where: { datasetVersion: "twiggy_genie_v1" } }),
  ).toBe(3000);
  expect(await db.sampleIntent.count()).toBe(40);
  for (const [filename, records] of [
    [
      "restaurants",
      await db.restaurant.findMany({
        where: { datasetVersion: "twiggy_genie_v1" },
        select: { id: true, sourceData: true },
      }),
    ],
    [
      "dishes",
      await db.dish.findMany({
        where: { datasetVersion: "twiggy_genie_v1" },
        select: { id: true, sourceData: true },
      }),
    ],
  ] as const) {
    const originals = JSON.parse(
      readFileSync(`data/extracted/twiggy_genie_v1/${filename}.json`, "utf8"),
    ) as { id: string }[];
    const lookup = new Map(records.map((r) => [r.id, r.sourceData]));
    for (const original of originals)
      expect(lookup.get(original.id)).toEqual(original);
  }
  expect(
    await db.dish.count({
      where: { datasetVersion: "twiggy_genie_v1", spiceLevel: 0 },
    }),
  ).toBe(430);
  expect(
    (await db.restaurant.findMany({ where: { active: true } })).every((r) =>
      /^R\d{3}$/.test(r.id),
    ),
  ).toBe(true);
});

test("restaurant filters, pagination, source menu fields and distance ETA work through HTTP", async ({
  request,
}) => {
  const all = await (await request.get("/api/restaurants?limit=120")).json();
  expect(all.total).toBe(120);
  expect(all.items).toHaveLength(120);
  const result = await (
    await request.get(
      "/api/restaurants?city=Bengaluru&cuisine=South%20Indian&minRating=4&isOpen=true&priceBand=2&maxPrice=400&lat=13.04221&lng=77.61355&maxEtaMinutes=120",
    )
  ).json();
  expect(result.items.length).toBeGreaterThan(0);
  for (const r of result.items) {
    expect(r.city).toBe("Bengaluru");
    expect(r.cuisine).toContain("South Indian");
    expect(r.rating).toBeGreaterThanOrEqual(4);
    expect(r.is_open).toBe(true);
    expect(r.price_band).toBe(2);
    expect(r.etaMinutes).toBeLessThanOrEqual(120);
  }
  const page = await (
    await request.get("/api/restaurants?limit=5&offset=5")
  ).json();
  expect(page.items.map((r: { id: string }) => r.id)).toEqual(
    all.items.slice(5, 10).map((r: { id: string }) => r.id),
  );
  const menu = await (
    await request.get("/api/restaurants/R001/menu?lat=13.04221&lng=77.61355")
  ).json();
  expect(menu.id).toBe("R001");
  expect(menu.dishes).toHaveLength(25);
  expect(menu.dishes[0]).toMatchObject({
    id: "D0001",
    restaurant_id: "R001",
    price: 343,
    veg_type: "veg",
    spice_level: 4,
    prep_minutes: 10,
  });
  expect(
    (await request.get("/api/restaurants?maxEtaMinutes=30")).status(),
  ).toBe(400);
  expect((await request.get("/api/restaurants?lat=20")).status()).toBe(400);
  expect(
    (await request.get("/api/restaurants?city=Delhi&city=Mumbai")).status(),
  ).toBe(400);
  expect(
    (await request.get("/api/restaurants?minPrice=500&maxPrice=100")).status(),
  ).toBe(400);
  const closed = await (
    await request.get("/api/restaurants?isOpen=false&limit=120")
  ).json();
  expect(closed.items.length).toBeGreaterThan(0);
  expect(closed.items.every((r: { is_open: boolean }) => !r.is_open)).toBe(
    true,
  );
});

test("dish filtering handles veg, egg, nonveg, Jain, allergens, spice, price and prep time", async ({
  request,
}) => {
  for (const diet of ["veg", "eggetarian", "jain"]) {
    const result = await (
      await request.get(
        `/api/dishes?diet=${diet}&excludeAllergens=peanut,milk&maxSpiceLevel=2&maxPrice=400&maxPrepMinutes=30&limit=120`,
      )
    ).json();
    expect(result.items.length).toBeGreaterThan(0);
    for (const d of result.items) {
      expect(d.veg_type).not.toBe("nonveg");
      if (diet !== "eggetarian") expect(d.veg_type).toBe("veg");
      if (diet === "jain") expect(d.jain_friendly).toBe(true);
      expect(d.allergens).not.toContain("peanut");
      expect(d.allergens).not.toContain("milk");
      expect(d.spice_level).toBeLessThanOrEqual(2);
      expect(d.price).toBeLessThanOrEqual(400);
      expect(d.prep_minutes).toBeLessThanOrEqual(30);
    }
  }
  const eggs = await (
    await request.get("/api/dishes?vegType=egg&limit=120")
  ).json();
  expect(eggs.total).toBeGreaterThan(0);
  expect(
    eggs.items.every((d: { veg_type: string }) => d.veg_type === "egg"),
  ).toBe(true);
  const meat = await (
    await request.get("/api/dishes?vegType=nonveg&limit=120")
  ).json();
  expect(meat.total).toBeGreaterThan(0);
  const mild = await (
    await request.get("/api/dishes?spiceLevel=0&limit=120")
  ).json();
  expect(mild.total).toBe(430);
});

test("backend totals, add/set/remove, single-kitchen policy and quote freshness", async ({
  playwright,
}) => {
  const api = await playwright.request.newContext({ baseURL: origin });
  await account(api);
  let quote = await add(api);
  expect(quote).toMatchObject({
    subtotalPaise: 34300,
    taxPaise: 1715,
    deliveryFeePaise: 2500,
    totalPaise: 38515,
    etaMinutes: 10,
    distanceKm: 0,
    checkoutReady: true,
  });
  expect(
    (
      await api.post("/api/cart/items", {
        headers,
        data: { dishId: "D0001", quantity: 1, pricePaise: 1 },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await api.post("/api/cart/items", {
        headers,
        data: { dishId: "D0026", quantity: 1 },
      })
    ).status(),
  ).toBe(409);
  quote = await (
    await api.put("/api/cart/items/D0001", { headers, data: { quantity: 3 } })
  ).json();
  expect(quote.subtotalPaise).toBe(102900);
  expect(quote.taxPaise).toBe(5145);
  expect(quote.totalPaise).toBe(110545);
  const old = quote;
  const oldPreview = await (
    await api.post("/api/orders/preview", { headers, data: {} })
  ).json();
  await add(api, "D0001");
  expect(
    (
      await api.post("/api/orders", {
        headers,
        data: {
          idempotencyKey: randomUUID(),
          confirmationId: oldPreview.preview_id,
          confirmed: true,
        },
      })
    ).status(),
  ).toBe(409);
  expect(
    (await api.delete("/api/cart/items/D0001", { headers, data: {} })).status(),
  ).toBe(200);
  expect((await (await api.get("/api/cart")).json()).totalPaise).toBe(0);
  await add(api);
  quote = await (await api.get("/api/cart")).json();
  const pricePreview = await (
    await api.post("/api/orders/preview", { headers, data: {} })
  ).json();
  const dish = await db.dish.findUniqueOrThrow({ where: { id: "D0001" } });
  try {
    await db.dish.update({
      where: { id: "D0001" },
      data: { pricePaise: dish.pricePaise + 100 },
    });
    expect(
      (
        await api.post("/api/orders", {
          headers,
          data: {
            idempotencyKey: randomUUID(),
            confirmationId: pricePreview.preview_id,
            confirmed: true,
          },
        })
      ).status(),
    ).toBe(409);
  } finally {
    await db.dish.update({
      where: { id: "D0001" },
      data: { pricePaise: dish.pricePaise },
    });
  }
  await api.dispose();
});

test("closed restaurants block additions and checkout but never prevent removal", async ({
  playwright,
}) => {
  const api = await playwright.request.newContext({ baseURL: origin });
  await account(api);
  await add(api);
  const openPreview = await (
    await api.post("/api/orders/preview", { headers, data: {} })
  ).json();
  try {
    await db.restaurant.update({
      where: { id: "R001" },
      data: { isOpen: false },
    });
    expect(
      (
        await api.post("/api/cart/items", {
          headers,
          data: { dishId: "D0001", quantity: 1 },
        })
      ).status(),
    ).toBe(409);
    const quote = await (await api.get("/api/cart")).json();
    expect(quote.checkoutReady).toBe(false);
    expect(
      (
        await api.post("/api/orders", {
          headers,
          data: {
            idempotencyKey: randomUUID(),
            confirmationId: openPreview.preview_id,
            confirmed: true,
          },
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await api.delete("/api/cart/items/D0001", { headers, data: {} })
      ).status(),
    ).toBe(200);
  } finally {
    await db.restaurant.update({
      where: { id: "R001" },
      data: { isOpen: true },
    });
    await api.dispose();
  }
});

test("missing coordinates, wrong city, distance and dietary/allergen restrictions fail closed", async ({
  playwright,
}) => {
  const api = await playwright.request.newContext({ baseURL: origin });
  await account(api, { latitude: null, longitude: null });
  let quote = await add(api);
  expect(quote.totalPaise).toBeNull();
  expect(quote.checkoutReady).toBe(false);
  expect(
    (
      await api.put("/api/me", {
        headers,
        data: { ...profile, latitude: null },
      })
    ).status(),
  ).toBe(400);
  await api.put("/api/me", { headers, data: { ...profile, city: "Mumbai" } });
  quote = await (await api.get("/api/cart")).json();
  expect(quote.checkoutReady).toBe(false);
  await api.put("/api/me", {
    headers,
    data: { ...profile, latitude: 19.1, longitude: 72.9 },
  });
  quote = await (await api.get("/api/cart")).json();
  expect(quote.issues.join(" ")).toContain("service radius");
  await api.delete("/api/cart", { headers, data: {} });
  await api.put("/api/me", { headers, data: { ...profile, diet: "jain" } });
  expect(
    (
      await api.post("/api/cart/items", {
        headers,
        data: { dishId: "D0001", quantity: 1 },
      })
    ).status(),
  ).toBe(409);
  await api.put("/api/me", { headers, data: { ...profile, diet: "veg" } });
  expect(
    (
      await api.post("/api/cart/items", {
        headers,
        data: { dishId: "D0002", quantity: 1 },
      })
    ).status(),
  ).toBe(409);
  await api.put("/api/me", {
    headers,
    data: { ...profile, allergens: ["gluten"] },
  });
  expect(
    (
      await api.post("/api/cart/items", {
        headers,
        data: { dishId: "D0003", quantity: 1 },
      })
    ).status(),
  ).toBe(409);
  await api.dispose();
});

test("distance formula and configurable tax/fees are deterministic server calculations", () => {
  const policy = commercePolicy();
  const near = deliveryEstimate(
    { lat: 13, lng: 77 },
    { lat: 13, lng: 77 },
    10,
    policy,
  );
  const far = deliveryEstimate(
    { lat: 13, lng: 77 },
    { lat: 13.05, lng: 77 },
    10,
    policy,
  );
  expect(near.etaMinutes).toBe(10);
  expect(far.etaMinutes).toBeGreaterThan(near.etaMinutes);
  expect(far.distanceKm).toBeGreaterThan(6);
  const custom = {
    ...policy,
    taxBps: 1000,
    deliveryTaxBps: 500,
    baseDeliveryPaise: 2000,
    includedKm: 2,
    perKmPaise: 1000,
  };
  expect(
    calculateTotals([{ unitPricePaise: 10001, quantity: 1 }], 4.2, custom),
  ).toMatchObject({
    subtotalPaise: 10001,
    foodTaxPaise: 1000,
    deliveryFeePaise: 5000,
    deliveryTaxPaise: 250,
    totalPaise: 16251,
  });
});

test("order idempotency, snapshots, owner cancellation, lifecycle and concurrent simulator ticks", async ({
  playwright,
}) => {
  const api = await playwright.request.newContext({ baseURL: origin });
  const stranger = await playwright.request.newContext({ baseURL: origin });
  await account(api);
  await account(stranger);
  await add(api);
  const first = await order(api);
  expect(first.record.status).toBe("PLACED");
  expect(first.record.events).toHaveLength(1);
  const replay = await (
    await api.post("/api/orders", { headers, data: first.body })
  ).json();
  expect(replay.id).toBe(first.record.id);
  expect((await (await api.get("/api/cart")).json()).items).toHaveLength(0);
  expect(
    (
      await stranger.post(`/api/orders/${first.record.id}/cancel`, {
        headers,
        data: {},
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await api.post(`/api/orders/${first.record.id}/cancel`, {
        headers,
        data: { reason: "Changed my mind" },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await api.post(`/api/orders/${first.record.id}/cancel`, {
        headers,
        data: {},
      })
    ).status(),
  ).toBe(200);
  await add(api);
  const second = await order(api);
  let time = new Date(Date.now() + 5000);
  const statuses = ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
  for (const status of statuses) {
    await Promise.all([runSimulatorTick(time), runSimulatorTick(time)]);
    const saved = await db.order.findUniqueOrThrow({
      where: { id: second.record.id },
      include: { events: true },
    });
    expect(saved.status).toBe(status);
    expect(saved.events.filter((e) => e.status === status)).toHaveLength(1);
    time = new Date(time.getTime() + 5000);
  }
  expect(
    (
      await api.post(`/api/orders/${second.record.id}/cancel`, {
        headers,
        data: {},
      })
    ).status(),
  ).toBe(409);
  const saved = await (await api.get(`/api/orders/${second.record.id}`)).json();
  expect(saved.totalPaise).toBe(second.quote.totalPaise);
  expect(saved.items[0]).toMatchObject({
    dishId: "D0001",
    unitPricePaise: 34300,
  });
  const sessionUser = await (await api.get("/api/me")).json();
  await db.user.update({
    where: { id: sessionUser.id },
    data: { role: "ADMIN" },
  });
  const metrics = await (await api.get("/api/admin")).json();
  expect(metrics.restaurants).toBe(120);
  expect(metrics.orders).toBeGreaterThan(0);
  expect(
    metrics.statuses.some((s: { status: string }) => s.status === "DELIVERED"),
  ).toBe(true);
  expect(
    (await db.order.findUniqueOrThrow({ where: { id: first.record.id } }))
      .status,
  ).toBe("CANCELLED");
  await api.dispose();
  await stranger.dispose();
});
