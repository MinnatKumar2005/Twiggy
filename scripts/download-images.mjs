import { mkdir, writeFile } from "node:fs/promises";
const ids = [
  "photo-1512621776951-a57141f2eefd",
  "photo-1579751626657-72bc17010498",
  "photo-1568901346375-23c9450c58cd",
  "photo-1565557623262-b51c2513a641",
  "photo-1579871494447-9811cf80d66c",
  "photo-1490645935967-10de6ba17061",
  "photo-1525351484163-7529414344d8",
  "photo-1546069901-ba9599a7e63c",
];
await mkdir("apps/web/public/food", { recursive: true });
for (const id of ids) {
  const response = await fetch(
    `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1100&q=85`,
  );
  if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
  await writeFile(
    `apps/web/public/food/${id}.jpg`,
    Buffer.from(await response.arrayBuffer()),
  );
  console.log(`Saved ${id}`);
}
