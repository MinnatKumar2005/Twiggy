"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Clock, Radio, ShoppingBag, Truck, XCircle } from "lucide-react";
import { Shell } from "./twiggy";
import { Button } from "./ui/button";
import { api } from "@/lib/api";
import { money } from "@/lib/data";
import type { orderSnapshot } from "@twiggy/server";
type Order = Awaited<ReturnType<typeof orderSnapshot>>["items"][number];
interface History {
  items: Order[];
  total: number;
  limit: number;
  offset: number;
}
const labels: Record<string, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
export function Orders({ orderId }: { orderId?: string } = {}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState("Connecting");
  const [filter, setFilter] = useState("all");
  const [busyId, setBusyId] = useState("");
  const [cancelId, setCancelId] = useState("");
  const [reason, setReason] = useState("");
  const merge = useCallback(
    (items: Order[]) =>
      setOrders((old) => {
        const map = new Map(old.map((o) => [o.id, o]));
        items.forEach((o) => {
          const previous = map.get(o.id);
          if (!previous || previous.statusUpdatedAt <= o.statusUpdatedAt)
            map.set(o.id, o);
        });
        return [...map.values()].sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        );
      }),
    [],
  );
  const load = useCallback(
    async (start = 0) => {
      const data = orderId
        ? {
            ...(await api<{ items: Order[]; total: number }>(
              `orders/${orderId}/tracking`,
            )),
            limit: 1,
            offset: 0,
          }
        : await api<History>(`orders/history?limit=100&offset=${start}`);
      merge(data.items);
      setTotal(data.total);
      setOffset(start + data.items.length);
      setError("");
      setLoading(false);
    },
    [merge, orderId],
  );
  useEffect(() => {
    let active = true;
    const initial = setTimeout(
      () =>
        void load().catch((e) => {
          if (active) {
            setError(e.message);
            setLoading(false);
          }
        }),
      0,
    );
    const source = new EventSource(
      orderId
        ? `/api/orders/events?orderId=${encodeURIComponent(orderId)}`
        : "/api/orders/events",
    );
    source.onopen = () => {
      if (active) setConnection("Live");
    };
    source.addEventListener("orders", (event) => {
      if (!active) return;
      const data = JSON.parse((event as MessageEvent).data) as {
        items: Order[];
        total: number;
      };
      merge(data.items);
      setTotal(data.total);
      setLoading(false);
      setConnection("Live");
      setError("");
    });
    source.addEventListener("session_expired", () => {
      source.close();
      if (active) {
        setConnection("Signed out");
        setError("Your session expired. Sign in again to track orders.");
      }
    });
    source.addEventListener("tracking_error", () => {
      if (active) setConnection("Reconnecting");
    });
    source.onerror = () => {
      if (active) setConnection("Reconnecting");
    };
    return () => {
      active = false;
      clearTimeout(initial);
      source.close();
    };
  }, [load, merge, orderId]);
  const activeOrders = orders.filter(
    (o) => !["DELIVERED", "CANCELLED"].includes(o.status),
  );
  const visible = orders.filter(
    (o) =>
      filter === "all" ||
      (filter === "active" && !["DELIVERED", "CANCELLED"].includes(o.status)) ||
      (filter === "delivered" && o.status === "DELIVERED") ||
      (filter === "cancelled" && o.status === "CANCELLED"),
  );
  return (
    <Shell>
      <div className="standard-page">
        <span className="eyebrow">YOUR FOOD JOURNEY</span>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Your next delicious moment.</h1>
          <span
            role="status"
            className="flex items-center gap-2 rounded-full bg-orange-50 px-3 py-2 text-xs text-orange-800"
          >
            <Radio size={14} />
            {connection} tracking
          </span>
        </div>
        <p className="page-description">
          {activeOrders.length} active · {total} saved orders. Status changes
          arrive from the backend.
        </p>
        <div className="info-note">
          <p>
            Orders marked simulated follow the backend simulator. ETA is an
            estimate, not live courier GPS. No payment is collected.
          </p>
        </div>
        {error && (
          <div role="alert" className="my-3 text-sm text-red-700">
            {error}{" "}
            <button
              onClick={() => void load().catch((e) => setError(e.message))}
              className="underline"
            >
              Retry
            </button>
          </div>
        )}
        {orderId && (
          <Link
            href="/orders"
            className="my-4 inline-block text-sm text-orange-700"
          >
            Back to all orders
          </Link>
        )}
        <div
          className="my-5 flex flex-wrap gap-2"
          aria-label="Order history filters"
        >
          {[
            ["all", "All orders"],
            ["active", "Active"],
            ["delivered", "Delivered"],
            ["cancelled", "Cancelled"],
          ].map(([key, text]) => (
            <Button
              key={key}
              size="sm"
              variant={filter === key ? "default" : "outline"}
              onClick={() => setFilter(key)}
            >
              {text}
            </Button>
          ))}
        </div>
        {loading ? (
          <p>Loading orders…</p>
        ) : !orders.length ? (
          <div className="empty-state">
            <ShoppingBag size={40} />
            <h2>No orders yet.</h2>
            <Link href="/restaurants" className="orange">
              Find your next favourite
            </Link>
          </div>
        ) : !visible.length ? (
          <p className="surface-card">
            No {filter} orders in the loaded history.
          </p>
        ) : (
          visible.map((order) => (
            <article
              key={order.id}
              className="surface-card mb-5"
              aria-label={`Order ${order.id}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-stone-500 break-all">
                    Order ID: {order.id}
                  </p>
                  <h2 className="mt-2">{order.restaurantName}</h2>
                  {!orderId && (
                    <Link
                      href={`/orders/${order.id}`}
                      className="mt-1 inline-block text-xs text-orange-700"
                    >
                      Open live tracking
                    </Link>
                  )}
                  <p className="mt-1 text-xs text-stone-500">
                    {new Date(order.createdAt).toLocaleString()} · {order.city}
                    {order.simulated ? " · Simulated" : ""}
                  </p>
                </div>
                <span
                  aria-label="Current order status"
                  className={`rounded-full px-3 py-2 text-xs font-semibold ${order.status === "CANCELLED" ? "bg-red-50 text-red-700" : order.status === "DELIVERED" ? "bg-green-50 text-green-800" : "bg-orange-50 text-orange-800"}`}
                >
                  {labels[order.status]}
                </span>
              </div>
              <div className="my-5 flex items-center gap-3 rounded-xl bg-stone-50 p-4">
                <Truck size={22} className="text-orange-600" />
                <div>
                  <b className="text-sm">
                    {order.status === "DELIVERED"
                      ? "Your order has arrived"
                      : order.status === "CANCELLED"
                        ? "Order cancelled"
                        : order.etaOverdue
                          ? "Initial ETA has passed"
                          : order.remainingMinutes === null
                            ? "Delivery estimate unavailable"
                            : `Estimated ${order.remainingMinutes} min remaining`}
                  </b>
                  {order.estimatedDeliveryAt &&
                    !["DELIVERED", "CANCELLED"].includes(order.status) && (
                      <p className="text-xs text-stone-500">
                        Quoted arrival:{" "}
                        {new Date(order.estimatedDeliveryAt).toLocaleTimeString(
                          [],
                          { hour: "2-digit", minute: "2-digit" },
                        )}
                        {order.etaOverdue
                          ? " · Waiting for a status update"
                          : ""}
                      </p>
                    )}
                </div>
              </div>
              <ol
                className="my-5 grid grid-cols-2 gap-3 sm:grid-cols-5"
                aria-label="Order progress timeline"
              >
                {order.timeline.map((step) => (
                  <li
                    key={step.status}
                    className={`rounded-xl border p-3 text-xs ${step.state === "current" ? "border-orange-300 bg-orange-50 text-orange-900" : step.state === "completed" ? "border-green-100 bg-green-50 text-green-800" : "border-stone-100 text-stone-400"}`}
                  >
                    <span className="mb-2 flex items-center gap-1">
                      {step.state === "completed" ||
                      (step.status === "DELIVERED" &&
                        step.state === "current") ? (
                        <Check size={14} />
                      ) : (
                        <Clock size={14} />
                      )}
                      {step.state}
                    </span>
                    <b>{labels[step.status]}</b>
                    {step.at && (
                      <p className="mt-1">
                        {new Date(step.at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
              {order.status === "CANCELLED" && (
                <p className="my-3 flex items-center gap-2 text-sm text-red-700">
                  <XCircle size={16} />
                  {order.cancellationReason ?? "Cancelled"}
                </p>
              )}
              <ul className="space-y-3">
                {order.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex justify-between gap-3 text-sm"
                  >
                    <span>
                      {item.quantity} × {item.name}
                    </span>
                    <b className="shrink-0">
                      {money(item.lineTotalPaise / 100)}
                    </b>
                  </li>
                ))}
              </ul>
              <div className="row-between subtotal">
                <span>Total including taxes and delivery</span>
                <b>{money(order.totalPaise / 100)}</b>
              </div>
              <p className="text-xs text-stone-500">{order.deliveryAddress}</p>
              {order.canCancel && (
                <div className="mt-4">
                  {cancelId === order.id ? (
                    <div className="rounded-xl border border-red-100 p-3">
                      <label className="text-sm">
                        Cancellation reason (optional)
                        <input
                          className="mt-2 w-full rounded-lg border p-2"
                          value={reason}
                          maxLength={300}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                      <div className="mt-3 flex gap-2">
                        <Button
                          size="sm"
                          disabled={busyId === order.id}
                          onClick={async () => {
                            setBusyId(order.id);
                            try {
                              await api(`orders/${order.id}/cancel`, "POST", {
                                reason: reason || undefined,
                              });
                              await load();
                              setCancelId("");
                              setReason("");
                            } catch (e) {
                              setError((e as Error).message);
                            } finally {
                              setBusyId("");
                            }
                          }}
                        >
                          Yes, cancel order
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setCancelId("")}
                        >
                          Keep order
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setCancelId(order.id);
                        setReason("");
                      }}
                    >
                      Cancel order
                    </Button>
                  )}
                </div>
              )}
            </article>
          ))
        )}
        {offset < total && (
          <Button
            variant="outline"
            onClick={() => void load(offset).catch((e) => setError(e.message))}
          >
            Load older orders
          </Button>
        )}
      </div>
    </Shell>
  );
}
