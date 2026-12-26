import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { db } from "@twiggy/database";
import { createApp } from "../../apps/server/src/mcp/app";
import { retireUserBearer } from "../../apps/server/src/mcp/tokens";
const exec = promisify(execFile);
test(
  "official MCP Inspector negotiates Streamable HTTP and executes all eight commerce tools",
  { timeout: 180000 },
  async () => {
    const startedAt = new Date().toISOString();
    const server = createApp().listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    let token = "";
    const records: { method: string; tool?: string; ok: boolean }[] = [];
    await mkdir("artifacts", { recursive: true });
    const configPath = `artifacts/inspector-${randomUUID()}.json`;
    let executable = process.env.INSPECTOR_NODE ?? process.execPath;
    try {
      executable = (
        await readFile("artifacts/inspector-node.txt", "utf8")
      ).trim();
    } catch {
      /* CI uses its supported Node runtime. */
    }
    try {
      const issued = await fetch(`${base}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet: "veg",
          allergens: [],
          city: "Bengaluru",
          budget: 10000,
        }),
      });
      assert.equal(issued.status, 200);
      ({ token } = (await issued.json()) as { token: string });
      await writeFile(
        configPath,
        JSON.stringify({
          mcpServers: {
            twiggy: {
              type: "streamable-http",
              url: `${base}/mcp`,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        }),
        { mode: 0o600 },
      );
      async function invoke(
        method: string,
        tool?: string,
        args?: Record<string, unknown>,
      ) {
        const flags = [
          "node_modules/@modelcontextprotocol/inspector/clients/launcher/build/index.js",
          "--cli",
          "--config",
          configPath,
          "--server",
          "twiggy",
          "--format",
          "json",
          "--method",
          method,
          ...(tool
            ? [
                "--tool-name",
                tool,
                "--tool-args-json",
                JSON.stringify(args ?? {}),
              ]
            : []),
        ];
        const { stdout } = await exec(executable, flags, {
          windowsHide: true,
          timeout: 25000,
          maxBuffer: 2 * 1024 * 1024,
        });
        const payload = JSON.parse(stdout);
        assert.ok(!payload.error, JSON.stringify(payload.error));
        const result = payload.result ?? payload;
        records.push({ method, tool, ok: true });
        return result;
      }
      const list = await invoke("tools/list");
      assert.equal(list.tools.length, 8);
      assert.deepEqual(
        list.tools.map((t: { name: string }) => t.name).sort(),
        [
          "search_restaurants",
          "get_menu",
          "add_to_cart",
          "view_cart",
          "preview_order",
          "place_order",
          "track_order",
          "cancel_order",
        ].sort(),
      );
      async function call(name: string, args: Record<string, unknown> = {}) {
        const result = await invoke("tools/call", name, args);
        const envelope =
          result.structuredContent ?? JSON.parse(result.content[0].text);
        assert.equal(envelope.ok, true, JSON.stringify(envelope.error));
        return envelope.data;
      }
      await call("search_restaurants", {
        city: "Bengaluru",
        is_open: true,
        limit: 3,
      });
      const menu = await call("get_menu", { restaurant_id: "R001" });
      const dish = menu.dishes.find(
        (d: {
          veg_type: string;
          allergenInfoKnown: boolean;
          available: boolean;
        }) => d.veg_type === "veg" && d.allergenInfoKnown && d.available,
      );
      assert.ok(dish);
      await call("add_to_cart", { dish_id: dish.id, quantity: 1 });
      const cart = await call("view_cart");
      assert.equal(cart.items.length, 1);
      const preview = await call("preview_order", {
        delivery: {
          address: "Inspector synthetic delivery fixture",
          city: "Bengaluru",
          latitude: menu.lat,
          longitude: menu.lng,
        },
      });
      assert.ok(preview.confirmation_id);
      const placed = await call("place_order", {
        preview_id: preview.confirmation_id,
        idempotency_key: randomUUID(),
        confirmed: true,
      });
      assert.equal(placed.status, "PLACED");
      assert.equal(
        (await call("track_order", { order_id: placed.id })).id,
        placed.id,
      );
      assert.equal(
        (await call("cancel_order", { order_id: placed.id })).status,
        "CANCELLED",
      );
      await writeFile(
        "data/submission/inspector.json",
        JSON.stringify(
          {
            startedAt,
            finishedAt: new Date().toISOString(),
            status: "PASS",
            inspectorVersion: "2.21.0",
            transport: "Streamable HTTP",
            endpoint: "/mcp",
            records,
            orderStatus: "CANCELLED",
            scope:
              "Real official Inspector CLI against isolated local commerce database; not a deployed endpoint or desktop GUI test.",
          },
          null,
          2,
        ),
      );
    } finally {
      if (token) await retireUserBearer(token);
      await unlink(configPath).catch(() => {});
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.$disconnect();
    }
  },
);
