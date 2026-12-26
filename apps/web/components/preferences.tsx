"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Heart, Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "./ui/button";
import { useCart } from "./store";
import type { preferenceSummary } from "@twiggy/server";
type Memory = Awaited<ReturnType<typeof preferenceSummary>>;

export function FavouriteButton({ restaurantId }: { restaurantId: string }) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void api<{ restaurantId: string }[]>("favourites")
      .then((rows) => {
        if (active) setSaved(rows.some((r) => r.restaurantId === restaurantId));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [restaurantId]);
  return (
    <div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-pressed={saved}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api(
              saved ? `favourites/${restaurantId}` : "favourites",
              saved ? "DELETE" : "POST",
              saved ? {} : { restaurantId },
            );
            setSaved(!saved);
            setError("");
          } catch (e) {
            setError(
              e instanceof Error ? e.message : "Sign in to save favourites.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <Heart size={16} fill={saved ? "currentColor" : "none"} />
        {saved ? "Saved favourite" : "Save favourite"}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function PreferencePanel() {
  const { user } = useCart();
  const [data, setData] = useState<Memory | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    void api<Memory>("preferences/summary")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!user?.profile) return;
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load, user?.profile]);
  return (
    <section className="surface-card mt-6" aria-label="Your food memory">
      <div className="row-between">
        <h2>Your usual, remembered</h2>
        <Sparkles className="text-orange-500" size={20} />
      </div>
      <p className="mt-2 text-sm text-stone-500">
        Learned from delivered orders. Current allergies and dietary
        restrictions always take priority.
      </p>
      {error && <p role="alert">{error}</p>}
      {!data ? (
        <p className="mt-4 text-sm">Loading food memory…</p>
      ) : (
        <>
          <h3 className="mt-5 font-semibold">Favourite restaurants</h3>
          {!data.favourites.length && (
            <p className="mt-2 text-sm text-stone-500">
              Save a favourite from its restaurant page.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {data.favourites.map((r) => (
              <div
                key={r.id}
                className="flex items-center gap-3 rounded-xl border border-orange-100 p-3 text-sm"
              >
                <Link href={`/restaurants/${r.id}`} className="font-medium">
                  {r.name}
                </Link>
                <button
                  type="button"
                  aria-label={`Remove favourite ${r.name}`}
                  onClick={async () => {
                    try {
                      await api(`favourites/${r.id}`, "DELETE", {});
                      load();
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                  className="text-orange-700"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <h3 className="mt-5 font-semibold">Usual orders</h3>
          {!data.usuals.length && (
            <p className="mt-2 text-sm text-stone-500">
              Your usual appears after an order is delivered. Cancelled orders
              are never learned.
            </p>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {data.usuals.map((u) => (
              <div key={u.restaurantId} className="rounded-xl bg-stone-50 p-4">
                <b>{u.restaurantName}</b>
                <p className="mt-1 text-xs text-stone-500">
                  {u.timesOrdered} delivered{" "}
                  {u.timesOrdered === 1 ? "order" : "orders"} · {u.cuisine}
                </p>
                <ul className="mt-3 space-y-1 text-sm">
                  {u.items.map((i) => (
                    <li key={i.dishId}>
                      {i.quantity} × {i.name}
                      {!i.compatible && (
                        <span className="block text-xs text-red-700">
                          {i.issues.join(" ")}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <p
                  className={`mt-3 text-xs ${u.compatible ? "text-green-700" : "text-red-700"}`}
                >
                  {u.compatible
                    ? "Current dietary checks passed. Fresh pricing and checkout confirmation still required."
                    : "Your current restrictions block this usual. Ask Genie for alternatives."}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-stone-500">
            Based on your latest {data.basedOnDeliveredOrders} delivered orders
            (up to {data.historyLimit}).
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link href="/dashboard">Ask Genie for my usual</Link>
          </Button>
        </>
      )}
    </section>
  );
}
