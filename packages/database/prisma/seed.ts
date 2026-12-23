import "dotenv/config";
import { db } from "../src/index";
import { importDataset } from "../src/import-dataset";
importDataset()
  .catch(() => {
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
