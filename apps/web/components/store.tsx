"use client";
import {
  Fragment,
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import type { CartItem, MenuItem, Restaurant, CartQuote } from "@twiggy/shared";
import { api } from "@/lib/api";
export interface ProfileData {
  name: string;
  phone: string;
  deliveryAddress: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: string[];
  budgetPaise: number;
  preferredCuisines: string[];
}
export interface SessionUser {
  id: string;
  email: string;
  role: "USER" | "ADMIN";
  profile: ProfileData;
}
export interface CatalogRestaurant extends Restaurant {
  dishes?: MenuItem[];
}
type CartData = CartQuote;
const Context = createContext<{
  cart: CartItem[];
  add: (item: MenuItem) => void;
  change: (id: string, delta: number) => void;
  total: number;
  quote: CartQuote | null;
  setQuantity: (id: string, quantity: number) => void;
  remove: (id: string) => void;
  clearCart: () => void;
  cartVersion: number;
  user: SessionUser | null;
  restaurants: CatalogRestaurant[];
  menu: MenuItem[];
  loading: boolean;
  error: string;
  refresh: () => Promise<void>;
  clearError: () => void;
}>({
  cart: [],
  add: () => {},
  change: () => {},
  total: 0,
  quote: null,
  setQuantity: () => {},
  remove: () => {},
  clearCart: () => {},
  cartVersion: 0,
  user: null,
  restaurants: [],
  menu: [],
  loading: true,
  error: "",
  refresh: async () => {},
  clearError: () => {},
});
export function AppProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname === "/signup" || pathname === "/login";
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartVersion, setVersion] = useState(0);
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [restaurants, setRestaurants] = useState<CatalogRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refreshSequence = useRef(0);
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const session = await api<{ user: SessionUser | null }>("auth/session");
      if (sequence !== refreshSequence.current) return;
      const location = new URLSearchParams();
      if (
        session.user?.profile.latitude != null &&
        session.user.profile.longitude != null
      ) {
        location.set("lat", String(session.user.profile.latitude));
        location.set("lng", String(session.user.profile.longitude));
      }
      const catalog = await api<CatalogRestaurant[]>(`catalog?${location}`);
      if (sequence !== refreshSequence.current) return;
      setUser(session.user);
      setRestaurants(catalog);
      if (session.user) {
        const data = await api<CartData>("cart");
        if (sequence !== refreshSequence.current) return;
        setCart(data.items);
        setVersion(data.version);
        setQuote(data);
      } else {
        setCart([]);
        setVersion(0);
        setQuote(null);
      }
      setError("");
    } catch (error) {
      if (sequence !== refreshSequence.current) return;
      setError(
        error instanceof Error ? error.message : "Unable to load account.",
      );
    } finally {
      if (sequence === refreshSequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);
  const change = (dishId: string, delta: number) => {
    if (!user) {
      // Clear the current workspace when switching to authentication.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
      return;
    }
    void api<CartData>("cart", "PATCH", { dishId, delta })
      .then((data) => {
        setCart(data.items);
        setVersion(data.version);
        setQuote(data);
        setError("");
      })
      .catch((error) => setError(error.message));
  };
  return (
    <Context.Provider
      value={{
        cart,
        add: (item) => change(item.id, 1),
        change,
        total: (quote?.subtotalPaise ?? 0) / 100,
        quote,
        setQuantity: (id, quantity) => {
          void api<CartData>(`cart/items/${id}`, "PUT", { quantity })
            .then((data) => {
              setQuote(data);
              setCart(data.items);
              setVersion(data.version);
              setError("");
            })
            .catch((e) => setError(e.message));
        },
        remove: (id) => {
          void api<CartData>(`cart/items/${id}`, "DELETE", {})
            .then((data) => {
              setQuote(data);
              setCart(data.items);
              setVersion(data.version);
              setError("");
            })
            .catch((e) => setError(e.message));
        },
        clearCart: () => {
          void api<CartData>("cart", "DELETE", {})
            .then((data) => {
              setQuote(data);
              setCart(data.items);
              setVersion(data.version);
              setError("");
            })
            .catch((e) => setError(e.message));
        },
        cartVersion,
        user,
        restaurants,
        menu: restaurants.flatMap((r) => r.dishes ?? []),
        loading,
        error,
        refresh,
        clearError: () => setError(""),
      }}
    >
      {error && (
        <div
          role="alert"
          className="info-note"
          style={{ position: "sticky", top: 0, zIndex: 60, margin: 0 }}
        >
          <span>{error}</span>
          <button onClick={() => void refresh()}>Retry</button>
          <button onClick={() => setError("")}>Dismiss</button>
        </div>
      )}
      {loading && !isAuthPage ? (
        <main className="empty-state large-empty" role="status">
          Loading your food companion…
        </main>
      ) : (
        <Fragment key={user?.id ?? "guest"}>{children}</Fragment>
      )}
    </Context.Provider>
  );
}
export const useCart = () => useContext(Context);
