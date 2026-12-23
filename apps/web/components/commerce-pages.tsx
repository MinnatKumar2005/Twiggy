"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Search,
  ArrowRight,
  Plus,
  Minus,
  Trash2,
  Leaf,
  Clock,
  MapPin,
  Star,
} from "lucide-react";
import { Shell, FoodCard } from "./twiggy";
import { CheckoutButton } from "./account-pages";
import { Button } from "./ui/button";
import { useCart, type CatalogRestaurant } from "./store";
import type { MenuItem } from "@twiggy/shared";
import { api } from "@/lib/api";
import { money } from "@/lib/data";
interface SearchResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}
interface AdminData {
  users: number;
  orders: number;
  restaurants: number;
  orderValuePaise: number;
  statuses: { status: string; count: number }[];
}
export function Admin() {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [kitchens, setKitchens] = useState<SearchResult<CatalogRestaurant>>({
    items: [],
    total: 0,
    limit: 24,
    offset: 0,
  });
  useEffect(() => {
    api<AdminData>("admin")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api<SearchResult<CatalogRestaurant>>(
        `restaurants?limit=120&q=${encodeURIComponent(query)}`,
      )
        .then((result) => {
          if (active) setKitchens(result);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);
  return (
    <Shell>
      <div className="standard-page">
        <span className="eyebrow">BEHIND THE GOOD FOOD</span>
        <h1>The bigger picture.</h1>
        <p className="page-description">
          Live aggregates from PostgreSQL. Order value is unpaid; it is not
          payment revenue.
        </p>
        {error && (
          <p role="alert" className="info-note">
            {error}
          </p>
        )}
        {data ? (
          <>
            <div className="stats-grid">
              {[
                { label: "Registered users", value: String(data.users) },
                { label: "Saved orders", value: String(data.orders) },
                { label: "Active kitchens", value: String(data.restaurants) },
                {
                  label: "Order value (unpaid)",
                  value: money(data.orderValuePaise / 100),
                },
              ].map((stat) => (
                <div className="surface-card stat" key={stat.label}>
                  <span className="muted text-xs">{stat.label}</span>
                  <h2>{stat.value}</h2>
                </div>
              ))}
            </div>
            <div className="surface-card">
              <h2>Order lifecycle counts</h2>
              {!data.statuses.length ? (
                <p className="muted text-sm mt-4">No orders yet.</p>
              ) : (
                data.statuses.map((s) => (
                  <div className="row-between mt-4" key={s.status}>
                    <span>{s.status.replaceAll("_", " ")}</span>
                    <b>{s.count}</b>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          <p>Loading aggregates…</p>
        )}
        <div className="surface-card mt-6">
          <div className="section-heading">
            <h2>Restaurant directory</h2>
            <span className="muted text-xs">{kitchens.total} kitchens</span>
          </div>
          <div className="search-field mb-5">
            <Search size={17} />
            <input
              aria-label="Search kitchen directory"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by kitchen or cuisine…"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Kitchen</th>
                  <th>City</th>
                  <th>Rating</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {kitchens.items.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>
                      <Link className="orange" href={`/restaurants/${r.id}`}>
                        {r.name}
                      </Link>
                    </td>
                    <td>{r.city}</td>
                    <td>{r.rating}</td>
                    <td>{r.is_open ? "Open" : "Closed"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Shell>
  );
}
function locationParams(user: ReturnType<typeof useCart>["user"]) {
  const params = new URLSearchParams();
  if (
    user?.profile.latitude !== null &&
    user?.profile.longitude !== null &&
    user
  ) {
    params.set("lat", String(user.profile.latitude));
    params.set("lng", String(user.profile.longitude));
  }
  return params;
}

export function Discovery() {
  const { restaurants, user } = useCart();
  const [q, setQ] = useState("");
  const [city, setCity] = useState(user?.profile.city ?? "");
  const [cuisine, setCuisine] = useState("");
  const [rating, setRating] = useState("");
  const [open, setOpen] = useState("");
  const [band, setBand] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<SearchResult<CatalogRestaurant>>({
    items: [],
    total: 0,
    limit: 24,
    offset: 0,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      const params = locationParams(user);
      for (const [key, value] of Object.entries({
        q,
        city,
        cuisine,
        minRating: rating,
        isOpen: open,
        priceBand: band,
        maxPrice,
        maxEtaMinutes: maxEta,
        offset: String(offset),
      }))
        if (value) params.set(key, value);
      api<SearchResult<CatalogRestaurant>>(`restaurants?${params}`)
        .then((data) => {
          if (!cancelled) {
            setData(data);
            setError("");
          }
        })
        .catch((e) => {
          if (!cancelled) setError(e.message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, city, cuisine, rating, open, band, maxPrice, maxEta, offset, user]);
  const choose =
    (setter: (value: string) => void) =>
    (event: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => {
      setter(event.target.value);
      setOffset(0);
    };
  return (
    <Shell>
      <div className="standard-page">
        <span className="eyebrow">FOLLOW YOUR CRAVINGS</span>
        <h1>Your next favourite is here.</h1>
        <p className="page-description">
          Explore the original hackathon catalog. Every result is searched on
          the server.
        </p>
        <div className="search-field">
          <Search size={19} />
          <input
            aria-label="Search restaurants"
            placeholder="Restaurant or cuisine…"
            value={q}
            onChange={choose(setQ)}
          />
        </div>
        <div className="commerce-filters">
          <label>
            City
            <select
              aria-label="Restaurant city"
              value={city}
              onChange={choose(setCity)}
            >
              <option value="">All cities</option>
              {[...new Set(restaurants.map((r) => r.city))]
                .sort()
                .map((city) => (
                  <option key={city}>{city}</option>
                ))}
            </select>
          </label>
          <label>
            Cuisine
            <select
              aria-label="Restaurant cuisine"
              value={cuisine}
              onChange={choose(setCuisine)}
            >
              <option value="">All cuisines</option>
              {[...new Set(restaurants.map((r) => r.cuisine))]
                .sort()
                .map((c) => (
                  <option key={c}>{c}</option>
                ))}
            </select>
          </label>
          <label>
            Minimum rating
            <select value={rating} onChange={choose(setRating)}>
              <option value="">Any rating</option>
              <option value="4">4.0+</option>
              <option value="4.5">4.5+</option>
            </select>
          </label>
          <label>
            Availability
            <select value={open} onChange={choose(setOpen)}>
              <option value="">All restaurants</option>
              <option value="true">Open now</option>
              <option value="false">Closed</option>
            </select>
          </label>
          <label>
            Price band
            <select value={band} onChange={choose(setBand)}>
              <option value="">Any price band</option>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {"₹".repeat(n)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Dish budget (₹)
            <input
              aria-label="Restaurant maximum dish price"
              type="number"
              min="0"
              value={maxPrice}
              onChange={choose(setMaxPrice)}
              placeholder="Any"
            />
          </label>
          <label>
            Maximum ETA (minutes)
            <input
              aria-label="Restaurant maximum ETA"
              type="number"
              min="1"
              value={maxEta}
              onChange={choose(setMaxEta)}
              disabled={user?.profile.latitude == null}
              placeholder={
                user?.profile.latitude == null ? "Set location first" : "Any"
              }
            />
          </label>
        </div>
        {user?.profile.latitude == null && (
          <p className="text-xs muted mb-5">
            <Link href="/profile" className="orange">
              Save delivery coordinates
            </Link>{" "}
            for distance and ETA filters. No location is guessed.
          </p>
        )}
        <div className="section-heading">
          <h2>Made for your kind of hungry</h2>
          <span className="muted text-sm">
            {loading ? "Searching…" : `${data.total} restaurants`}
          </span>
        </div>
        {error && (
          <p role="alert" className="info-note">
            {error}
          </p>
        )}
        <div className="food-grid">
          {data.items.map((r) => (
            <FoodCard key={r.id} restaurant={r} />
          ))}
        </div>
        {!loading && !data.items.length && (
          <div className="empty-state">
            <Search />
            <h3>No restaurants match those filters.</h3>
          </div>
        )}
        <div className="row-between mt-6">
          <Button
            variant="outline"
            disabled={!offset}
            onClick={() => setOffset((v) => Math.max(0, v - 24))}
          >
            Previous
          </Button>
          <span className="text-xs muted">
            {data.total ? offset + 1 : 0}–{Math.min(offset + 24, data.total)} of{" "}
            {data.total}
          </span>
          <Button
            variant="outline"
            disabled={offset + 24 >= data.total}
            onClick={() => setOffset((v) => v + 24)}
          >
            Next
          </Button>
        </div>
      </div>
    </Shell>
  );
}

export function RestaurantDetail({ id }: { id: string }) {
  const { user, add } = useCart();
  const [restaurant, setRestaurant] = useState<CatalogRestaurant | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [diet, setDiet] = useState("");
  const [allergens, setAllergens] = useState(
    user?.profile.allergens.join(",") ?? "",
  );
  const [spice, setSpice] = useState("");
  const [budget, setBudget] = useState("");
  const [prep, setPrep] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const params = locationParams(user);
      api<CatalogRestaurant>(`restaurants/${id}/menu?${params}`)
        .then((r) => {
          if (active) setRestaurant(r);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
      const filters = new URLSearchParams({ restaurantId: id, limit: "120" });
      for (const [key, value] of Object.entries({
        diet,
        excludeAllergens: allergens,
        maxSpiceLevel: spice,
        maxPrice: budget,
        maxPrepMinutes: prep,
        q,
      }))
        if (value) filters.set(key, value);
      api<SearchResult<MenuItem>>(`dishes?${filters}`)
        .then((d) => {
          if (active) {
            setItems(d.items);
            setError("");
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, user, diet, allergens, spice, budget, prep, q]);
  return (
    <Shell cartPanel>
      <div className="standard-page detail-page">
        <Link href="/restaurants" className="back-link">
          ← Back to discoveries
        </Link>
        {!restaurant ? (
          <p>{error || "Loading the menu…"}</p>
        ) : (
          <>
            <div className="restaurant-cover">
              <img src={restaurant.image} alt="Food inspiration" />
              <span className="cover-label">
                {restaurant.city} ·{" "}
                {restaurant.is_open ? "OPEN FOR ORDERS" : "CURRENTLY CLOSED"}
              </span>
            </div>
            <div className="section-heading mt-7">
              <div>
                <span className="eyebrow">
                  {restaurant.id} · {restaurant.cuisine}
                </span>
                <h1>{restaurant.name}</h1>
                <p className="muted mt-2">{restaurant.city}</p>
              </div>
              <span className="large-rating">
                <Star size={17} />
                {restaurant.rating}
              </span>
            </div>
            <div className="restaurant-facts">
              <span>
                <Clock size={16} />
                {restaurant.time}
              </span>
              <span>
                <MapPin size={16} />
                {restaurant.distanceKm === null
                  ? "Set delivery location"
                  : `${restaurant.distanceKm} km estimated road distance`}
              </span>
              <span>{"₹".repeat(restaurant.price_band)} price band</span>
            </div>
            <p className="text-sm muted mt-4">
              {
                (restaurant as CatalogRestaurant & { description?: string })
                  .description
              }
            </p>
            {!restaurant.is_open && (
              <p className="info-note">
                This restaurant is closed. You can browse, but adding items and
                placing orders are disabled.
              </p>
            )}
            <div className="menu-heading">
              <h2>What’s cooking</h2>
              <span className="muted text-xs">{items.length} dishes</span>
            </div>
            <div className="search-field">
              <Search size={16} />
              <input
                aria-label="Search menu"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search dishes…"
              />
            </div>
            <div className="commerce-filters">
              <label>
                Diet
                <select
                  aria-label="Menu diet"
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                >
                  <option value="">All dishes</option>
                  {["veg", "nonveg", "jain", "eggetarian"].map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
              <label>
                Exclude allergens
                <input
                  aria-label="Exclude menu allergens"
                  value={allergens}
                  onChange={(e) => setAllergens(e.target.value)}
                  placeholder="peanut, milk"
                />
              </label>
              <label>
                Maximum spice
                <select
                  value={spice}
                  onChange={(e) => setSpice(e.target.value)}
                >
                  <option value="">Any spice level</option>
                  {[0, 1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Maximum price (₹)
                <input
                  type="number"
                  min="0"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </label>
              <label>
                Preparation (minutes)
                <input
                  type="number"
                  min="1"
                  value={prep}
                  onChange={(e) => setPrep(e.target.value)}
                />
              </label>
            </div>
            {error && <p role="alert">{error}</p>}
            {items.map((item) => (
              <div className="menu-item" key={item.id}>
                <div>
                  <span
                    className={
                      item.vegetarian ? "diet-mark" : "diet-mark nonveg"
                    }
                  >
                    ●
                  </span>
                  <h3>{item.name}</h3>
                  <b>{money(item.price)}</b>
                  <p>
                    {item.veg_type}{" "}
                    {item.jain_friendly ? "· Jain-friendly" : ""} · Spice{" "}
                    {item.spice_level}/5 · {item.prep_minutes} min prep
                  </p>
                  <p>
                    {item.allergens.length
                      ? `Contains: ${item.allergens.join(", ")}`
                      : "No allergens listed in dataset"}{" "}
                    · {item.id}
                  </p>
                </div>
                <div className="menu-item-visual">
                  <img src={item.image} alt="Food inspiration" />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!restaurant.is_open}
                    onClick={() => add(item)}
                  >
                    <Plus size={14} />
                    ADD
                  </Button>
                </div>
              </div>
            ))}
            {!items.length && (
              <div className="empty-state">
                <Leaf />
                <h3>No dishes match these filters.</h3>
              </div>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}

export function CartPage() {
  const { cart, quote, change, remove, clearCart, refresh } = useCart();
  const [note, setNote] = useState("");
  return (
    <Shell>
      <div className="standard-page">
        <span className="eyebrow">A LITTLE FEAST, ALL YOURS</span>
        <h1>Good choices. Great meal.</h1>
        <p className="page-description">
          {quote?.restaurantName ?? "Your next favourite is waiting."} · Prices
          and delivery are calculated by the server.
        </p>
        {!cart.length ? (
          <div className="empty-state large-empty">
            <h2>Your cart is empty.</h2>
            <Button asChild>
              <Link href="/restaurants">
                Explore restaurants <ArrowRight size={16} />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="checkout-grid">
            <div className="surface-card">
              {cart.map(({ item, quantity, lineTotalPaise }) => (
                <div className="checkout-item" key={item.id}>
                  <img src={item.image} alt="Food inspiration" />
                  <div>
                    <h3>{item.name}</h3>
                    <p>{money(item.price)} each</p>
                  </div>
                  <div className="quantity">
                    <button
                      aria-label={`Remove one ${item.name}`}
                      onClick={() => change(item.id, -1)}
                    >
                      <Minus size={14} />
                    </button>
                    {quantity}
                    <button
                      aria-label={`Add one ${item.name}`}
                      onClick={() => change(item.id, 1)}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  <b>{money(lineTotalPaise / 100)}</b>
                  <button
                    aria-label={`Remove ${item.name}`}
                    onClick={() => remove(item.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <label className="field-label mt-6">
                A note for the kitchen
                <textarea
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Special requests…"
                />
              </label>
              <Button variant="ghost" className="mt-4" onClick={clearCart}>
                Clear cart
              </Button>
            </div>
            <div className="surface-card bill">
              <h2>The delicious details</h2>
              {quote && (
                <>
                  <div className="row-between">
                    <span>Item subtotal</span>
                    <b>{money(quote.subtotalPaise / 100)}</b>
                  </div>
                  <div className="row-between">
                    <span>Food tax ({quote.policy.taxBps / 100}%)</span>
                    <span>{money(quote.foodTaxPaise / 100)}</span>
                  </div>
                  <div className="row-between">
                    <span>
                      Delivery{" "}
                      {quote.distanceKm !== null
                        ? `· ${quote.distanceKm} km`
                        : ""}
                    </span>
                    <span>
                      {quote.deliveryFeePaise === null
                        ? "Set location"
                        : money(quote.deliveryFeePaise / 100)}
                    </span>
                  </div>
                  {quote.deliveryTaxPaise > 0 && (
                    <div className="row-between">
                      <span>Delivery tax</span>
                      <span>{money(quote.deliveryTaxPaise / 100)}</span>
                    </div>
                  )}
                  <div className="row-between subtotal">
                    <b>Total</b>
                    <b>
                      {quote.totalPaise === null
                        ? "Awaiting location"
                        : money(quote.totalPaise / 100)}
                    </b>
                  </div>
                  {quote.etaMinutes !== null && (
                    <p className="text-xs muted">
                      Estimated {quote.etaMinutes} min: {quote.prepMinutes} min
                      preparation + {quote.travelMinutes} min travel.
                    </p>
                  )}
                  {quote.issues.length > 0 && (
                    <div className="info-note">
                      <div>
                        {quote.issues.map((issue) => (
                          <p key={issue}>{issue}</p>
                        ))}
                        <Link href="/profile" className="orange text-xs">
                          Update delivery details →
                        </Link>
                      </div>
                    </div>
                  )}
                  <Button
                    variant="outline"
                    className="w-full mt-3"
                    onClick={() => void refresh()}
                  >
                    Refresh quote
                  </Button>
                  <CheckoutButton note={note} />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
