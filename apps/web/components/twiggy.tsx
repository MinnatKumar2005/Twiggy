"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Flame,
  Heart,
  LayoutDashboard,
  Leaf,
  MapPin,
  Menu,
  MessageCircle,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  User,
  UtensilsCrossed,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { money, photo } from "@/lib/data";
import { LogoutButton } from "./account-pages";
export { Discovery, RestaurantDetail, CartPage } from "./commerce-pages";
import { useConversation } from "./use-conversation";
export { Admin } from "./commerce-pages";
export { Auth, Profile, Orders } from "./account-pages";
import { useCart } from "./store";
import type { Restaurant } from "@twiggy/shared";

export function Logo() {
  return (
    <Link href="/" className="logo">
      <span className="logo-icon">
        <Sparkles size={22} />
      </span>
      <span>
        twiggy
        <span className="logo-genie">
          genie<span className="orange">.</span>
        </span>
      </span>
    </Link>
  );
}
const nav = [
  { href: "/dashboard", label: "Ask Genie", icon: Sparkles },
  { href: "/restaurants", label: "Explore food", icon: Compass },
  { href: "/orders", label: "My orders", icon: ShoppingBag },
  { href: "/profile", label: "My profile", icon: User },
];
export function Shell({
  children,
  cartPanel = false,
}: {
  children: React.ReactNode;
  cartPanel?: boolean;
}) {
  const path = usePathname();
  const { user } = useCart();
  const [open, setOpen] = useState(false);
  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? "mobile-open" : ""}`}>
        <Logo />
        <button
          className="mobile-close"
          onClick={() => setOpen(false)}
          aria-label="Close menu"
        >
          <X />
        </button>
        <div className="workspace-label">YOUR FOOD COMPANION</div>
        <nav>
          {nav.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              className={path.startsWith(href) ? "nav-item active" : "nav-item"}
            >
              <Icon size={19} />
              {label}
              {href === "/dashboard" && <span className="tiny-new">AI</span>}
            </Link>
          ))}
        </nav>
        <div className="sidebar-note">
          <div className="mini-spark">
            <Sparkles size={21} />
          </div>
          <h4>Good food. Zero guesswork.</h4>
          <p>Your next favourite meal is just a conversation away.</p>
          <Link href="/dashboard">
            Let’s find it <ArrowUpRight size={15} />
          </Link>
        </div>
        <div className="sidebar-bottom">
          <Link href={user?.role === "ADMIN" ? "/admin" : "/profile"}>
            <LayoutDashboard size={17} />{" "}
            {user?.role === "ADMIN" ? "Admin dashboard" : "Account settings"}
          </Link>
          <Link href="/profile" className="user-block">
            <span className="avatar">{user?.profile.name[0] ?? "G"}</span>
            <span>
              <b>{user?.profile.name ?? "Welcome"}</b>
              <small>Food explorer</small>
            </span>
            <ChevronRight size={16} />
          </Link>
        </div>
      </aside>
      <div className="workspace">
        <header className="app-header">
          <button
            className="mobile-menu"
            aria-label="Open navigation"
            onClick={() => setOpen(true)}
          >
            <Menu />
          </button>
          <div className="location">
            <MapPin size={19} className="orange" />
            <span>
              <small>DELIVERING TO</small>
              <b>{user?.profile.city || "Set your delivery city"}</b>
            </span>
            <ChevronDown size={15} />
          </div>
          <div className="header-right">
            {user && <LogoutButton />}
            <span className="demo-pill">
              <span />
              Hackathon preview
            </span>
            <Link href="/cart" className="header-cart" aria-label="Open cart">
              <ShoppingBag size={20} />
            </Link>
            <Link href="/profile" className="avatar small">
              {user?.profile.name[0] ?? "G"}
            </Link>
          </div>
        </header>
        <div className={cartPanel ? "workspace-columns" : "workspace-single"}>
          <main>{children}</main>
          {cartPanel && <CartPanel />}
        </div>
      </div>
    </div>
  );
}

export function FoodCard({ restaurant }: { restaurant: Restaurant }) {
  return (
    <Link href={`/restaurants/${restaurant.id}`} className="food-card">
      <div className="food-image">
        <img src={restaurant.image} alt={restaurant.name} />
        <span className="image-tag">{restaurant.tag}</span>
        <span className="save-food">
          <Heart size={16} />
        </span>
      </div>
      <div className="food-info">
        <div className="row-between">
          <h3>{restaurant.name}</h3>
          <span className="rating">
            <Star size={12} fill="currentColor" />
            {restaurant.rating}
          </span>
        </div>
        <p>{restaurant.cuisine}</p>
        <div className="food-meta">
          <Clock size={13} />
          {restaurant.time}
          <span>·</span>
          <span>
            {restaurant.minPricePaise === null
              ? "Menu available"
              : `From ${money(restaurant.minPricePaise / 100)}`}
          </span>
        </div>
      </div>
    </Link>
  );
}

export function CartPanel() {
  const { cart, total, change } = useCart();
  return (
    <aside className="cart-panel">
      <div className="row-between">
        <h3>
          Your little feast <span className="orange">.</span>
        </h3>
        <span className="cart-count">
          {cart.reduce((s, x) => s + x.quantity, 0)}
        </span>
      </div>
      <p className="muted text-sm mt-2">Good things are on the way.</p>
      {cart.length === 0 ? (
        <div className="empty-cart">
          <div className="bag-illustration">
            <ShoppingBag size={43} strokeWidth={1.3} />
            <span>
              <Sparkles size={17} />
            </span>
          </div>
          <h4>
            A little empty.
            <br />A lot of possibilities.
          </h4>
          <p>
            Find something you love.
            <br />
            Genie will take it from there.
          </p>
          <Link href="/restaurants">
            Explore delicious things <ArrowRight size={14} />
          </Link>
        </div>
      ) : (
        <div className="cart-items">
          {cart.map(({ item, quantity }) => (
            <div className="cart-line" key={item.id}>
              <img src={item.image} alt={item.name} />
              <div>
                <b>{item.name}</b>
                <small>{money(item.price)}</small>
                <div className="quantity">
                  <button
                    onClick={() => change(item.id, -1)}
                    aria-label={`Remove one ${item.name}`}
                  >
                    <Minus size={12} />
                  </button>
                  <span>{quantity}</span>
                  <button
                    onClick={() => change(item.id, 1)}
                    aria-label={`Add one ${item.name}`}
                  >
                    <Plus size={12} />
                  </button>
                </div>
              </div>
            </div>
          ))}
          <div className="row-between subtotal">
            <span>Subtotal</span>
            <b>{money(total)}</b>
          </div>
          <Button asChild className="w-full">
            <Link href="/cart">
              Review cart <ArrowRight size={15} />
            </Link>
          </Button>
          <p className="text-xs muted mt-3">Delivery charges shown in cart.</p>
        </div>
      )}
      <div className="cart-bottom">
        <Leaf size={18} />
        <span>
          A little greener, every order.
          <small>Thoughtful food. Thoughtful choices.</small>
        </span>
      </div>
    </aside>
  );
}

export function Dashboard() {
  const [input, setInput] = useState("");
  const { restaurants, user } = useCart();
  const {
    messages,
    send: saveMessage,
    busy,
    history,
    activeId,
    selectConversation,
    newConversation,
    error: chatError,
  } = useConversation();
  async function send(text: string) {
    if (!text.trim() || busy) return;
    await saveMessage(text);
    setInput("");
  }
  return (
    <Shell cartPanel>
      <div className="dashboard">
        <div className="page-eyebrow">
          <span className="online-dot" /> A LITTLE INTELLIGENCE. A LOT OF
          DELICIOUS.
        </div>
        <div className="greeting">
          <h1>
            Good food starts with
            <br />a little <span>“hey, Genie.”</span>
            <span className="greeting-spark">✧</span>
          </h1>
          <p>
            Your mood. Your cravings. Your perfect meal.
            <br className="mobile-break" /> Let’s find something that feels like
            you.
          </p>
        </div>
        <div className="genie-welcome">
          <span className="genie-avatar">
            <Sparkles size={24} />
          </span>
          <div>
            <div className="row gap-2">
              <b>Your personal food Genie</b>
              <span className="ai-badge">AI COMPANION</span>
            </div>
            <p>
              Hey {user?.profile.name.split(" ")[0] ?? "there"}! What sounds
              good today? Tell me what you’re craving,
              <br className="desktop-break" /> or let’s discover a delicious
              little surprise together.
            </p>
          </div>
        </div>
        <div className="row-between mt-5">
          <select
            aria-label="Conversation history"
            value={activeId}
            onChange={(e) => selectConversation(e.target.value)}
            className="border rounded-lg p-2 text-xs"
          >
            <option value="">New conversation</option>
            {history.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={newConversation}>
            New chat
          </Button>
        </div>
        {chatError && (
          <p role="alert" className="orange">
            {chatError}
          </p>
        )}
        <div className="prompt-grid">
          {[
            {
              icon: Flame,
              title: "Something I’m craving",
              text: "“Spicy, comforting, under ₹300”",
              prompt: "Find me something spicy and comforting under ₹300",
            },
            {
              icon: Leaf,
              title: "Keep it light & fresh",
              text: "A feel-good meal for a good day",
              prompt: "I would like a light and fresh vegetarian lunch",
            },
            {
              icon: Zap,
              title: "Quick bites, big flavour",
              text: "Less waiting. More enjoying.",
              prompt: "Show me a quick meal for a busy day",
            },
            {
              icon: Heart,
              title: "Surprise me, Genie",
              text: "My next favourite is out there",
              prompt: "Surprise me with something delicious",
            },
          ].map(({ icon: Icon, title, text, prompt }) => (
            <button
              key={title}
              className="prompt-card"
              onClick={() => send(prompt)}
            >
              <span className="prompt-icon">
                <Icon size={19} />
              </span>
              <span>
                <b>{title}</b>
                <small>{text}</small>
              </span>
              <ArrowUpRight size={16} />
            </button>
          ))}
        </div>
        {messages.length > 0 && (
          <div className="conversation" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={`chat-message ${m.role}`}>
                <b>{m.role === "user" ? "You" : "Genie"}</b>
                <p>{m.text}</p>
              </div>
            ))}
            <p className="text-xs muted">
              Messages saved privately. Live AI replies are not connected yet.
            </p>
          </div>
        )}
        <form
          className="chat-box"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <div className="chat-input-row">
            <Sparkles size={20} className="orange" />
            <input
              aria-label="Message Genie"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Tell Genie what’s on your mind (or your plate)…"
            />
            <Button
              size="icon"
              type="submit"
              disabled={!input.trim() || busy}
              aria-label="Send message"
            >
              <ArrowUp size={19} />
            </Button>
          </div>
          <div className="chat-box-footer">
            <span>
              <span className="keyboard-key">↵</span> to send · a little magic
              awaits
            </span>
            <span>
              Powered by your cravings <Sparkles size={11} />
            </span>
          </div>
        </form>
        <p className="ai-disclaimer">
          <ShieldCheck size={12} /> Your messages are saved privately · Live AI
          integration coming next
        </p>
        <section className="recommendations">
          <div className="section-heading">
            <div>
              <span className="eyebrow">A LITTLE INSPIRATION</span>
              <h2>
                Good taste, just around you <span>↘</span>
              </h2>
            </div>
            <Link href="/restaurants">
              Explore all <ArrowRight size={15} />
            </Link>
          </div>
          <div className="food-grid dashboard-food">
            {restaurants.slice(0, 3).map((r) => (
              <FoodCard key={r.id} restaurant={r} />
            ))}
          </div>
        </section>
        <div className="daily-note">
          <span>✧</span>
          <p>
            Life’s too short for <b>“what should I eat?”</b>
          </p>
          <span>LET GENIE HANDLE THAT.</span>
        </div>
      </div>
    </Shell>
  );
}

export function Landing() {
  const { restaurants } = useCart();
  return (
    <div className="landing">
      <header className="landing-nav">
        <Logo />
        <nav>
          <Link href="/restaurants">Explore restaurants</Link>
          <Link href="/dashboard">
            Meet Genie <Sparkles size={14} />
          </Link>
        </nav>
        <div>
          <Button asChild variant="ghost">
            <Link href="/login">Log in</Link>
          </Button>
          <Button asChild>
            <Link href="/dashboard">
              Let’s eat <ArrowUpRight size={16} />
            </Link>
          </Button>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="hero-badge">
              <Sparkles size={14} /> YOUR NEXT CRAVING HAS A COMPANION
            </span>
            <h1>
              Great food.
              <br />
              Less scrolling.
              <br />
              <span>A little magic.</span>
            </h1>
            <p>
              Meet Genie, your personal AI food companion.
              <br />
              Tell us your mood. We’ll find your next
              <br className="desktop-break" /> “how did you know?” meal.
            </p>
            <div className="hero-actions">
              <Button asChild>
                <Link href="/dashboard">
                  Find my perfect meal <Sparkles size={17} />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/restaurants">
                  Explore food <ArrowUpRight size={17} />
                </Link>
              </Button>
            </div>
            <div className="hero-proof">
              <div className="avatar-stack">
                <span>AK</span>
                <span>JM</span>
                <span>RS</span>
              </div>
              <div>
                <div className="stars">★★★★★</div>
                <small>Made for good food people. Like you.</small>
              </div>
            </div>
          </div>
          <div className="hero-visual">
            <div className="hero-orbit" />
            <img
              className="hero-food"
              src={photo("photo-1512621776951-a57141f2eefd", 1100)}
              alt="A vibrant bowl of fresh seasonal vegetables and grains"
            />
            <span className="floating-note note-top">
              <span className="note-icon">
                <Leaf size={21} />
              </span>
              <span>
                <b>Fresh finds. Just for you.</b>
                <small>A little healthy. A lot of happy.</small>
              </span>
            </span>
            <span className="floating-note note-bottom">
              <span className="genie-avatar">
                <Sparkles size={23} />
              </span>
              <span>
                <small>YOUR GENIE SAYS</small>
                <b>“I know just the thing.”</b>
              </span>
              <span className="mini-check">
                <Check size={13} />
              </span>
            </span>
            <span className="floating-star">✧</span>
            <div className="hero-photo-caption">
              GOOD FOOD. GREAT MOOD. <span>↗</span>
            </div>
          </div>
        </section>
        <div className="trust-strip">
          <span>LESS GUESSWORK. MORE GOOD FOOD.</span>
          <div>
            <MessageCircle size={19} /> Say it like you crave it
          </div>
          <div>
            <UtensilsCrossed size={19} /> Discover your next favourite
          </div>
          <div>
            <ShoppingBag size={19} /> Your whole order, together
          </div>
        </div>
        <section className="landing-restaurants">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE NEIGHBOURHOOD FAVOURITES</span>
              <h2>A good place to start.</h2>
            </div>
            <Link href="/restaurants">
              See what’s cooking <ArrowRight size={17} />
            </Link>
          </div>
          <div className="food-grid">
            {restaurants.slice(0, 3).map((r) => (
              <FoodCard key={r.id} restaurant={r} />
            ))}
          </div>
        </section>
        <section className="bottom-cta">
          <Sparkles size={35} />
          <h2>Your cravings have found their person.</h2>
          <p>Well, their Genie. Let’s make your next meal a good one.</p>
          <Button asChild>
            <Link href="/dashboard">
              Say hey to Genie <ArrowRight size={17} />
            </Link>
          </Button>
        </section>
      </main>
      <footer>
        <Logo />
        <span>Built with a little magic for the AccioJob Hackathon.</span>
        <span>© {new Date().getFullYear()} TWIGGY GENIE</span>
      </footer>
    </div>
  );
}
