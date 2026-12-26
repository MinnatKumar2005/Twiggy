"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { Shell, Logo } from "./twiggy";
import { Button } from "./ui/button";
import { useCart, type ProfileData } from "./store";
import { api } from "@/lib/api";
import { money, photo } from "@/lib/data";
import { PreferencePanel } from "./preferences";

export function Auth({ signup = false }: { signup?: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      await api(`auth/${signup ? "signup" : "login"}`, "POST", {
        email: data.get("email"),
        password: data.get("password"),
        ...(signup ? { name: data.get("name") } : {}),
      });
      // Initialize a fresh private workspace after the server sets the session cookie.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/dashboard");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <div className="auth-story">
        <Logo />
        <div>
          <span className="eyebrow">YOUR CRAVINGS. OUR MAGIC.</span>
          <h1>
            A good meal.
            <br />A better day.
            <br />
            <span>A little Genie.</span>
          </h1>
          <p>Your next favourite meal starts with you.</p>
        </div>
        <img
          src={photo("photo-1546069901-ba9599a7e63c", 900)}
          alt="Colourful fresh food bowl"
        />
        <small>Made with care for the AccioJob Hackathon.</small>
      </div>
      <div className="auth-form-panel">
        <Link href="/" className="back-link">
          ← Back to home
        </Link>
        <div className="auth-form">
          <span className="genie-avatar">
            <Sparkles size={25} />
          </span>
          <h1>{signup ? "A seat at the table." : "Hey, good to see you."}</h1>
          <p className="page-description">
            {signup
              ? "Create your account. Find your kind of delicious."
              : "Log in to your food companion."}
          </p>
          <form method="post" onSubmit={submit}>
            {signup && (
              <label className="field-label">
                Your name
                <input
                  required
                  maxLength={100}
                  name="name"
                  autoComplete="name"
                  placeholder="Your full name"
                />
              </label>
            )}
            <label className="field-label">
              Email address
              <input
                name="email"
                type="email"
                maxLength={254}
                required
                autoComplete="email"
                placeholder="you@example.com"
              />
            </label>
            <label className="field-label">
              Password
              <input
                name="password"
                type="password"
                minLength={12}
                maxLength={128}
                required
                autoComplete={signup ? "new-password" : "current-password"}
                placeholder="At least 12 characters"
              />
            </label>
            {error && (
              <p className="info-note" role="alert">
                {error}
              </p>
            )}
            <Button disabled={busy} className="w-full mt-3">
              {busy ? "Please wait…" : signup ? "Create account" : "Log in"}
              <ArrowRight size={16} />
            </Button>
          </form>
          <p className="auth-switch">
            {signup ? "Already part of the table?" : "New around here?"}{" "}
            <Link href={signup ? "/login" : "/signup"}>
              {signup ? "Log in" : "Create an account"}
            </Link>
          </p>
          <p className="text-xs muted text-center mt-6">
            Your session is stored in a secure, HTTP-only cookie.
          </p>
        </div>
      </div>
    </div>
  );
}

export function LogoutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api("auth/logout", "POST", {});
            // Full navigation discards all private in-memory state on logout.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.assign("/login");
          } catch (error) {
            setError((error as Error).message);
            setBusy(false);
          }
        }}
      >
        {busy ? "Logging out…" : "Log out"}
      </Button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}

export function Profile() {
  const { user, refresh, loading } = useCart();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus("");
    const data = new FormData(event.currentTarget);
    const list = (name: string) =>
      String(data.get(name) ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    try {
      const profile: ProfileData = {
        name: String(data.get("name")),
        phone: String(data.get("phone")),
        deliveryAddress: String(data.get("deliveryAddress")),
        city: String(data.get("city")),
        latitude: data.get("latitude") ? Number(data.get("latitude")) : null,
        longitude: data.get("longitude") ? Number(data.get("longitude")) : null,
        diet: data.get("diet") as ProfileData["diet"],
        allergens: list("allergens"),
        budgetPaise: Math.round(Number(data.get("budget")) * 100),
        preferredCuisines: list("preferredCuisines"),
      };
      await api("me", "PUT", profile);
      await refresh();
      setStatus("Your profile has been saved.");
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell>
      <div className="standard-page profile-page">
        <span className="eyebrow">A LITTLE MORE YOU</span>
        <h1>Your taste. Your space.</h1>
        <p className="page-description">
          Your preferences, saved just for you.
        </p>
        {loading || !user ? (
          <p>Loading your profile…</p>
        ) : (
          <>
            <div className="surface-card profile-summary">
              <span className="avatar profile-avatar">
                {user.profile.name[0]}
              </span>
              <div>
                <h2>{user.profile.name}</h2>
                <p className="muted">{user.email}</p>
              </div>
              <LogoutButton />
            </div>
            <form className="surface-card mt-6" onSubmit={save}>
              <h2>The basics</h2>
              <div className="form-grid mt-6">
                <label className="field-label">
                  Delivery latitude
                  <input
                    name="latitude"
                    aria-label="Delivery latitude"
                    type="number"
                    min="-90"
                    max="90"
                    step="any"
                    defaultValue={user.profile.latitude ?? ""}
                  />
                </label>
                <label className="field-label">
                  Delivery longitude
                  <input
                    name="longitude"
                    aria-label="Delivery longitude"
                    type="number"
                    min="-180"
                    max="180"
                    step="any"
                    defaultValue={user.profile.longitude ?? ""}
                  />
                </label>
                {[
                  { name: "name", label: "Full name" },
                  { name: "phone", label: "Phone number" },
                  { name: "city", label: "City" },
                ].map((field) => (
                  <label key={field.name} className="field-label">
                    {field.label}
                    <input
                      name={field.name}
                      required={field.name === "name"}
                      defaultValue={
                        user.profile[field.name as "name" | "phone" | "city"]
                      }
                    />
                  </label>
                ))}
                <label className="field-label">
                  Email address
                  <input value={user.email} readOnly type="email" />
                  <small className="muted">
                    Email changes require a verification flow, coming later.
                  </small>
                </label>
                <label className="field-label">
                  Diet
                  <select
                    aria-label="Diet"
                    name="diet"
                    defaultValue={user.profile.diet}
                    className="w-full border rounded-lg p-3 mt-2"
                  >
                    {["veg", "nonveg", "jain", "eggetarian"].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  Meal budget (₹)
                  <input
                    name="budget"
                    type="number"
                    min="0"
                    max="100000"
                    step="0.01"
                    defaultValue={user.profile.budgetPaise / 100}
                  />
                </label>
                <label className="field-label">
                  Allergens (comma-separated)
                  <input
                    name="allergens"
                    defaultValue={user.profile.allergens.join(", ")}
                    placeholder="Peanuts, milk"
                  />
                </label>
                <label className="field-label">
                  Preferred cuisines (comma-separated)
                  <input
                    name="preferredCuisines"
                    defaultValue={user.profile.preferredCuisines.join(", ")}
                    placeholder="Italian, South Indian"
                  />
                </label>
              </div>
              <label className="field-label mt-6">
                Delivery address
                <textarea
                  name="deliveryAddress"
                  maxLength={500}
                  defaultValue={user.profile.deliveryAddress}
                />
              </label>
              <p className="text-xs muted mt-3">
                Preferences help personalize discovery. Always confirm allergy
                requirements directly with the kitchen.
              </p>
              <Button disabled={busy} className="mt-5">
                {busy ? "Saving…" : "Save profile"}
                <Check size={15} />
              </Button>
              {status && (
                <p role="status" className="orange text-sm mt-4">
                  {status}
                </p>
              )}
            </form>
            <PreferencePanel />
          </>
        )}
      </div>
    </Shell>
  );
}

interface OrderData {
  id: string;
  status: string;
  totalPaise: number;
  subtotalPaise: number;
  taxPaise: number;
  deliveryFeePaise: number;
  etaMinutes: number | null;
  simulated: boolean;
  events: { id: string; status: string; source: string; createdAt: string }[];
  createdAt: string;
  deliveryAddress: string;
  city: string;
  items: {
    id: string;
    name: string;
    quantity: number;
    unitPricePaise: number;
  }[];
  confirmation: { acceptedAt: string } | null;
}
export function CheckoutButton({ note }: { note: string }) {
  const { refresh, quote } = useCart();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{
    preview_id: string | null;
    expires_at: string | null;
    requires_additional_confirmation: boolean;
    cart: { quoteToken: string; totalPaise: number | null; issues: string[] };
  } | null>(null);
  const [additional, setAdditional] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const router = useRouter();
  const current =
    preview && quote && preview.cart.quoteToken === quote.quoteToken
      ? preview
      : null;
  return (
    <>
      <div className="info-note">
        <p>
          This saves a hackathon order. Payment and restaurant dispatch are not
          connected.
        </p>
      </div>
      {current && (
        <div
          className="my-3 rounded-xl border border-orange-200 p-3"
          aria-label="Checkout preview"
        >
          <b>Review total: {money((current.cart.totalPaise ?? 0) / 100)}</b>
          <p className="my-2 text-sm">
            Includes taxes and delivery. Confirm only if these items and
            quantities are correct.
          </p>
          {current.requires_additional_confirmation && (
            <label className="flex gap-2 text-sm">
              <input
                type="checkbox"
                checked={additional}
                onChange={(e) => setAdditional(e.target.checked)}
              />
              I additionally confirm this order exceeds ₹2,000, including taxes
              and delivery.
            </label>
          )}
        </div>
      )}
      <Button
        disabled={
          busy ||
          !quote?.checkoutReady ||
          !!(current?.requires_additional_confirmation && !additional)
        }
        className="w-full"
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            if (!current) {
              const next = await api<NonNullable<typeof preview>>(
                "orders/preview",
                "POST",
                {},
              );
              if (!next.preview_id) throw new Error(next.cart.issues.join(" "));
              setPreview(next);
              setAdditional(false);
              setKey(crypto.randomUUID());
            } else {
              await api<OrderData>("orders", "POST", {
                idempotencyKey: key,
                confirmationId: current.preview_id,
                confirmed: true,
                additionalConfirmed: additional,
                kitchenNote: note,
              });
              setPreview(null);
              setAdditional(false);
              await refresh();
              router.push("/orders");
            }
          } catch (error) {
            setError((error as Error).message);
            setPreview(null);
            setAdditional(false);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy
          ? "Checking order..."
          : current
            ? "Yes, confirm hackathon order"
            : "Preview order"}
      </Button>
      {error && (
        <p role="alert" className="orange mt-3">
          {error}
        </p>
      )}
    </>
  );
}

export { Orders } from "./orders-experience";
