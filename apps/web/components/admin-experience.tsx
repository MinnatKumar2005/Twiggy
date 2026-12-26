"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { Shell } from "./twiggy";
import { Button } from "./ui/button";
import { api } from "@/lib/api";
import { money } from "@/lib/data";

interface AdminData {
  users: number;
  orders: number;
  restaurants: number;
  totalRestaurants: number;
  dishes: number;
  availableDishes: number;
  activeOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  simulatedRevenuePaise: number;
  statuses: { status: string; count: number }[];
  popularDishes: {
    dishId: string;
    name: string;
    quantity: number;
    orders: number;
  }[];
  popularCuisines: { cuisine: string; orders: number }[];
  recentOrders: {
    id: string;
    status: string;
    restaurantName: string | null;
    totalPaise: number;
    simulated: boolean;
    createdAt: string;
    items: { name: string; quantity: number }[];
  }[];
  importReports: {
    id: string;
    dataset: string;
    status: string;
    startedAt: string;
    finishedAt: string | null;
    report: Record<string, unknown>;
  }[];
  mcpLogs: {
    id: string;
    userId: string;
    toolName: string;
    status: string;
    durationMs: number;
    errorCode: string | null;
    createdAt: string;
  }[];
}
export function Admin() {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      setData(await api<AdminData>("admin"));
      setError("");
    } catch (e) {
      setData(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(() => void load(), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 15000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [load]);
  return (
    <Shell>
      <div className="standard-page">
        <span className="eyebrow">OPERATIONS, WITH CLARITY</span>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>The bigger picture.</h1>
          <Link
            href="/evaluations"
            className="text-sm font-semibold text-orange-600"
          >
            Open evaluation lab
          </Link>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void load()}
          >
            <RefreshCw size={14} />
            Refresh
          </Button>
        </div>
        <p className="page-description">
          Live PostgreSQL metrics Â· refreshes every 15 seconds Â· admin access
          only.
        </p>
        <div className="info-note">
          <ShieldCheck size={18} />
          <p>
            Simulated revenue counts delivered simulated orders only. These are
            hackathon order values, not collected payments. Popularity is based
            on delivered orders.
          </p>
        </div>
        {error && (
          <p role="alert" className="my-4 text-red-700">
            {error}
          </p>
        )}
        {!data ? (
          !error && <p>Loading operationsâ€¦</p>
        ) : (
          <>
            <div className="my-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                [
                  "Total users",
                  data.users,
                  "Registered accounts, including evaluation profiles",
                ],
                [
                  "Total restaurants",
                  data.totalRestaurants,
                  `${data.restaurants} active`,
                ],
                [
                  "Total dishes",
                  data.dishes,
                  `${data.availableDishes} available in active restaurants`,
                ],
                ["Total orders", data.orders, "All saved orders"],
                [
                  "Active orders",
                  data.activeOrders,
                  "Placed through out for delivery",
                ],
                [
                  "Delivered orders",
                  data.deliveredOrders,
                  "Completed lifecycle",
                ],
                [
                  "Cancelled orders",
                  data.cancelledOrders,
                  "Excluded from revenue and popularity",
                ],
                [
                  "Simulated revenue",
                  money(data.simulatedRevenuePaise / 100),
                  "Delivered simulated order value",
                ],
              ].map(([label, value, help]) => (
                <div key={String(label)} className="surface-card">
                  <p className="text-xs text-stone-500">{label}</p>
                  <h2 className="my-2">{value}</h2>
                  <p className="text-xs text-stone-400">{help}</p>
                </div>
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="surface-card">
                <h2>Popular dishes</h2>
                {!data.popularDishes.length && (
                  <p className="mt-4 text-sm text-stone-500">
                    No delivered dishes yet.
                  </p>
                )}
                <ol className="mt-4 space-y-4">
                  {data.popularDishes.map((d, i) => (
                    <li
                      key={d.dishId}
                      className="flex justify-between gap-3 text-sm"
                    >
                      <span>
                        <span className="mr-3 text-orange-600">{i + 1}</span>
                        {d.name}
                        <small className="block text-stone-400">
                          {d.dishId} Â· {d.orders} orders
                        </small>
                      </span>
                      <b>{d.quantity} portions</b>
                    </li>
                  ))}
                </ol>
              </section>
              <section className="surface-card">
                <h2>Popular cuisines</h2>
                {!data.popularCuisines.length && (
                  <p className="mt-4 text-sm text-stone-500">
                    Cuisine insights appear after delivery.
                  </p>
                )}
                <div className="mt-4 space-y-4">
                  {data.popularCuisines.map((c) => (
                    <div key={c.cuisine}>
                      <div className="row-between text-sm">
                        <span>{c.cuisine}</span>
                        <b>{c.orders} orders</b>
                      </div>
                      <div className="mt-2 h-2 rounded-full bg-stone-100">
                        <div
                          className="h-2 rounded-full bg-orange-400"
                          style={{
                            width: `${(c.orders / Math.max(1, data.popularCuisines[0].orders)) * 100}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
            <section className="surface-card mt-5">
              <h2>Recent orders</h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Restaurant / dishes</th>
                      <th>Status</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentOrders.map((o) => (
                      <tr key={o.id} className="border-t border-stone-100">
                        <td className="py-3">
                          <span className="block max-w-40 break-all text-xs">
                            {o.id}
                          </span>
                          <small className="text-stone-400">
                            {new Date(o.createdAt).toLocaleString()}
                          </small>
                        </td>
                        <td className="p-3">
                          <b>{o.restaurantName ?? "Historical restaurant"}</b>
                          <small className="block text-stone-500">
                            {o.items
                              .map((i) => `${i.quantity} Ã— ${i.name}`)
                              .join(", ")}
                          </small>
                        </td>
                        <td className="p-3 text-xs">
                          {o.status.replaceAll("_", " ")}
                          <small className="block text-orange-600">
                            {o.simulated ? "Simulated" : "Not simulated"}
                          </small>
                        </td>
                        <td className="py-3 font-medium whitespace-nowrap">
                          {money(o.totalPaise / 100)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!data.recentOrders.length && (
                <p className="mt-4 text-sm text-stone-500">No orders yet.</p>
              )}
            </section>
            <section className="surface-card mt-5">
              <h2>Dataset import reports</h2>
              {!data.importReports.length && (
                <p className="mt-3 text-sm text-stone-500">
                  No recorded import runs. Run the dataset importer or sync an
                  existing report.
                </p>
              )}
              <div className="mt-4 space-y-3">
                {data.importReports.map((report) => (
                  <details
                    key={report.id}
                    className="rounded-xl border border-stone-100 p-3"
                  >
                    <summary className="cursor-pointer text-sm">
                      <b>{report.dataset}</b> Â· {report.status} Â·{" "}
                      {new Date(report.startedAt).toLocaleString()}
                      {report.report.provenance === "historical-file"
                        ? " Â· Historical report"
                        : ""}
                    </summary>
                    <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs text-stone-600">
                      {JSON.stringify(report.report, null, 2)}
                    </pre>
                  </details>
                ))}
              </div>
            </section>
            <section className="surface-card mt-5">
              <h2>MCP execution logs</h2>
              <p className="mt-1 text-xs text-stone-500">
                Latest 100 gateway executions, including external MCP clients.
                Credentials, arguments and delivery details are not logged here.
              </p>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Tool</th>
                      <th>User</th>
                      <th>Result</th>
                      <th>Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.mcpLogs.map((log) => (
                      <tr key={log.id} className="border-t border-stone-100">
                        <td className="py-3 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="p-3 font-medium text-orange-800">
                          {log.toolName}
                        </td>
                        <td className="p-3">
                          <span className="block max-w-32 break-all">
                            {log.userId}
                          </span>
                        </td>
                        <td className="p-3">
                          {log.status}
                          {log.errorCode && (
                            <span className="block text-red-700">
                              {log.errorCode}
                            </span>
                          )}
                        </td>
                        <td className="py-3">{log.durationMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!data.mcpLogs.length && (
                <p className="mt-3 text-sm text-stone-500">
                  No MCP executions recorded yet.
                </p>
              )}
            </section>
            <p className="mt-5 text-xs text-stone-500">
              Customer order tracking is available on{" "}
              <Link href="/orders" className="text-orange-700">
                My orders
              </Link>
              . Admin access is checked by the server on every request.
            </p>
          </>
        )}
      </div>
    </Shell>
  );
}
