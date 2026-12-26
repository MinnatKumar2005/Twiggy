import { config } from "dotenv";
config({ path: "packages/database/.env", quiet: true });
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
const { db } = await import("../packages/database/src/index");
const startedAt = new Date().toISOString();
const root = "data/extracted/twiggy_genie_v1";
try {
  const names = ["restaurants", "dishes", "intents"] as const;
  const sources = await Promise.all(
    names.map(
      async (name) =>
        JSON.parse(await readFile(`${root}/${name}.json`, "utf8")) as {
          id: string | number;
        }[],
    ),
  );
  const actual = [
    await db.restaurant.findMany({
      where: { datasetVersion: "twiggy_genie_v1" },
    }),
    await db.dish.findMany({ where: { datasetVersion: "twiggy_genie_v1" } }),
    await db.sampleIntent.findMany({
      where: { datasetVersion: "twiggy_genie_v1" },
    }),
  ];
  const failures: string[] = [];
  for (let index = 0; index < names.length; index++) {
    if (actual[index].length !== sources[index].length)
      failures.push(`${names[index]} count mismatch`);
    for (const original of sources[index]) {
      const stored = actual[index].find((row) => row.id === original.id);
      if (!stored || !isDeepStrictEqual(stored.sourceData, original))
        failures.push(
          `${names[index]} ${original.id}: missing or changed source fields`,
        );
    }
  }
  const result = {
    startedAt,
    finishedAt: new Date().toISOString(),
    counts: Object.fromEntries(
      names.map((name, index) => [name, actual[index].length]),
    ),
    failures,
    status: failures.length ? "FAIL" : "PASS",
    scope:
      "Actual configured PostgreSQL rows, exact original identifiers and complete sourceData compared with all 3160 original records.",
  };
  await mkdir("data/submission", { recursive: true });
  await writeFile(
    "data/submission/dataset.json",
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result, null, 2));
  if (failures.length) process.exitCode = 1;
} finally {
  await db.$disconnect();
}
