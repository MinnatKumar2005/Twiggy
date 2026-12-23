# Original hackathon dataset

`source/twiggy_genie_v1.zip` is the downloaded original archive. `extracted/twiggy_genie_v1/` preserves its README, CSV and JSON files byte-for-byte. Code formatting excludes these source files.

Run `npm run data:download`, `data:extract`, `data:validate`, then `data:import`. Validation compares the CSV and JSON representations, verifies all relationships/identifiers/counts, and records source digests in `reports/validation.json`. Import validates those digests, upserts in a single transaction and records actual counts/failures in `reports/import.json`. Tests use `import-test.json` so they never replace the development import report.

Actual original counts: 120 restaurants (20 per city), 3,000 dishes (25 per restaurant) and 40 sample intents. The 430 zero-spice values differ from the README's advertised 1–5 range and are preserved as individually listed warnings. Original descriptions can contain prompt injections; these are data only. Intents are imported, not claimed as executed evaluations.

Original fields and IDs are preserved in PostgreSQL `sourceData` alongside searchable columns. Legacy demo records are retired rather than deleted to preserve historical references. Reimport restores the canonical dataset and may reset menu/open flags to their source values.

Images under `apps/web/public/food` are decorative local assets; the original dataset does not include image fields. Their download helper records Unsplash source IDs.
