import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { db, Prisma } from "./index";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const version = "twiggy_genie_v1";
interface SourceRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}
interface SourceDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}
interface SourceIntent {
  id: number;
  profile: Prisma.InputJsonValue;
  text: string;
  expect: Prisma.InputJsonValue;
}
const photos = [
  "photo-1512621776951-a57141f2eefd",
  "photo-1565557623262-b51c2513a641",
  "photo-1579871494447-9811cf80d66c",
  "photo-1579751626657-72bc17010498",
];
// Images are decorative local assets; source records have no photography field.
const image = (index: number) => `/food/${photos[index % photos.length]}.jpg`;
export async function importDataset() {
  let reportId: string | undefined;
  const report: Record<string, unknown> = {
    dataset: version,
    startedAt: new Date().toISOString(),
    imported: { restaurants: 0, dishes: 0, intents: 0 },
    failures: [],
  };
  try {
    reportId = (
      await db.datasetImportReport.create({
        data: {
          dataset: version,
          status: "RUNNING",
          report: report as Prisma.InputJsonValue,
          startedAt: new Date(String(report.startedAt)),
        },
      })
    ).id;
    const validation = JSON.parse(
      await readFile(`${root}data/reports/validation.json`, "utf8"),
    );
    if (!validation.valid)
      throw new Error(
        "Dataset validation failed. Run python scripts/dataset.py validate.",
      );
    const load = async <T>(name: string): Promise<T> => {
      const bytes = await readFile(
        `${root}data/extracted/${version}/${name}.json`,
      );
      if (
        createHash("sha256").update(bytes).digest("hex") !==
        validation.filesSha256[`${name}.json`]
      )
        throw new Error(`${name}: changed since validation`);
      return JSON.parse(bytes.toString("utf8"));
    };
    const restaurants = await load<SourceRestaurant[]>("restaurants");
    const dishes = await load<SourceDish[]>("dishes");
    const intents = await load<SourceIntent[]>("intents");
    await db.$transaction(
      async (tx) => {
        for (const [index, r] of restaurants.entries()) {
          const data = {
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
            sourceData: r as unknown as Prisma.InputJsonValue,
            datasetVersion: version,
            active: true,
            image: image(index),
            tag: r.is_open ? "Open for orders" : "Currently closed",
            deliveryMinutesMin: 1,
            deliveryMinutesMax: 1,
          };
          await tx.restaurant.upsert({
            where: { id: r.id },
            create: { id: r.id, ...data },
            update: data,
          });
        }
        // Chunked iteration bounds the working set; one transaction keeps the import atomic.
        for (let i = 0; i < dishes.length; i += 100) {
          for (const d of dishes.slice(i, i + 100)) {
            const data = {
              restaurantId: d.restaurant_id,
              name: d.name,
              description: "",
              pricePaise: Math.round(d.price * 100),
              image: image(Number(d.restaurant_id.slice(1)) - 1),
              diet: d.veg_type === "egg" ? ("eggetarian" as const) : d.veg_type,
              vegType: d.veg_type,
              jainFriendly: d.jain_friendly,
              spiceLevel: d.spice_level,
              prepMinutes: d.prep_minutes,
              rating: d.rating,
              allergens: d.allergens,
              allergenInfoKnown: Array.isArray(d.allergens),
              sourceData: d as unknown as Prisma.InputJsonValue,
              datasetVersion: version,
              available: true,
            };
            await tx.dish.upsert({
              where: { id: d.id },
              create: { id: d.id, ...data },
              update: data,
            });
          }
        }
        for (const intent of intents)
          await tx.sampleIntent.upsert({
            where: { id: intent.id },
            create: {
              ...intent,
              sourceData: intent as unknown as Prisma.InputJsonValue,
              datasetVersion: version,
            },
            update: {
              ...intent,
              sourceData: intent as unknown as Prisma.InputJsonValue,
              datasetVersion: version,
            },
          });
        const retiredRestaurants = await tx.restaurant.updateMany({
          where: { datasetVersion: null, active: true },
          data: { active: false, isOpen: false },
        });
        const retiredDishes = await tx.dish.updateMany({
          where: { datasetVersion: null, available: true },
          data: { available: false },
        });
        report.retiredLegacy = {
          restaurants: retiredRestaurants.count,
          dishes: retiredDishes.count,
        };
      },
      { timeout: 120000, maxWait: 10000 },
    );
    report.imported = {
      restaurants: await db.restaurant.count({
        where: { datasetVersion: version },
      }),
      dishes: await db.dish.count({ where: { datasetVersion: version } }),
      intents: await db.sampleIntent.count({
        where: { datasetVersion: version },
      }),
    };
    report.validationWarnings = validation.warningCount;
    report.archiveSha256 = validation.archiveSha256;
  } catch (error) {
    report.failures = [
      error instanceof Error
        ? error.message
            .replace(
              /postgres(?:ql)?:\/\/[^\s@]+@/gi,
              "postgresql://[redacted]@",
            )
            .slice(0, 1000)
        : "Unknown import error",
    ];
    throw error;
  } finally {
    report.finishedAt = new Date().toISOString();
    if (reportId)
      await db.datasetImportReport.update({
        where: { id: reportId },
        data: {
          status: (report.failures as unknown[]).length
            ? "FAILED"
            : "SUCCEEDED",
          finishedAt: new Date(String(report.finishedAt)),
          report: report as Prisma.InputJsonValue,
        },
      });
    await mkdir(`${root}data/reports`, { recursive: true });
    const label =
      process.env.TWIGGY_TEST_RUN === "1" ? "import-test.json" : "import.json";
    await writeFile(
      `${root}data/reports/${label}`,
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report, null, 2));
  }
}
