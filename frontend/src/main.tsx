import { useEffect, useState, useRef, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
type Dish = {
  id: string;
  name: string;
  price_paise: number;
  quantity: number;
  eta_minutes: number;
  veg_type: string;
  allergens: string[];
  spice_level: number;
};
type Cart = {
  items: Dish[];
  total_paise: number;
  version: number;
  eta_minutes: number;
  budget_inr: number | null;
};
type Preview = Cart & { confirmation_id: string; extra_required: boolean };
type Order = Cart & {
  order_id: string;
  status: string;
  city: string;
  address: string;
};
type Place = {
  match: Dish;
  id: string;
  name: string;
  cuisine: string;
  is_open: boolean;
  from_paise: number;
  eta_minutes: number;
  rating: number;
};
type Trace = { name: string; args: object; result: unknown; error: boolean };
type Turn = { mode?: string; text: string; reply: string; trace: Trace[] };
type Profile = {
  city: string;
  address: string;
  diet: string;
  budget: number | null;
  allergens: string[];
  lat: number | null;
  lng: number | null;
};
const initial: Profile = {
  city: "Bengaluru",
  address: "",
  diet: "veg",
  allergens: [],
  budget: null,
  lat: null,
  lng: null,
};
const money = (n: number) => "₹" + (n / 100).toLocaleString("en-IN");
// Local development and Docker use a same-origin proxy. Vercel can call a hosted API directly.
const apiOrigin = (import.meta.env.VITE_API_ORIGIN || "")
  .trim()
  .replace(/\/+$/, "");
async function api(
  path: string,
  data?: object,
  method = data ? "POST" : "GET",
  signal?: AbortSignal,
) {
  const r = await fetch(apiOrigin + "/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + sessionStorage.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    signal,
  }).catch((error) => {
    if (signal?.aborted) throw error;
    throw Error("Could not connect to Twiggy. Please try again in a moment.");
  });
  const contentType = r.headers.get("content-type") || "";
  if (
    !contentType.includes("application/json") &&
    !(
      r.ok &&
      (path === "events" || path === "chat") &&
      contentType.includes("text/event-stream")
    )
  ) {
    throw Error(
      r.status === 404
        ? "The Twiggy API could not be found. Check the deployment's API address."
        : "The Twiggy service is unavailable. Please try again shortly.",
    );
  }
  if (!r.ok) {
    if (r.status === 401 && sessionStorage.token) {
      sessionStorage.removeItem("token");
      location.reload();
    }
    const detail = (await r.json()).detail;
    throw Error(
      typeof detail === "string"
        ? detail
        : detail?.[0]?.msg || "Please check your input",
    );
  }
  return r;
}
async function json(path: string, data?: object, method?: string) {
  return (await api(path, data, method)).json();
}
async function listen(
  path: string,
  data: object | undefined,
  onEvent: (e: any) => void,
  signal?: AbortSignal,
) {
  const reader = (await api(path, data, undefined, signal))
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  let pending = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunks = (pending + value).split("\n\n");
    pending = chunks.pop()!;
    for (const c of chunks)
      if (c.startsWith("data: ")) onEvent(JSON.parse(c.slice(6)));
  }
}
function displayMessage(value: string) {
  return value
    .replace(/\b[DR]\d{3,4}\b/gi, "")
    .replace(/Please specify its dish ID\./gi, "Please name the dish.")
    .trim();
}

function activitySummary(trace: Trace) {
  if (trace.error) return "This step couldn’t be completed.";
  const result = trace.result as {
    result?: unknown[];
    items?: Dish[];
    total_paise?: number;
    status?: string;
    order?: Order;
    second_preview?: Preview;
  } | null;
  const entries = Array.isArray(result) ? result : result?.result;
  if (Array.isArray(entries))
    return entries.length + " " + (entries.length === 1 ? "result" : "results");
  const cart = result?.order ?? result?.second_preview ?? result;
  if (cart?.items)
    return cart.items.length
      ? cart.items.map((d) => d.quantity + " × " + d.name).join(", ") +
          " · " +
          money(cart.total_paise ?? 0)
      : "Your cart is empty.";
  return result?.status?.replaceAll("_", " ") ?? "Completed";
}

function DishPhoto({ dish }: { dish: Pick<Dish, "name"> }) {
  const base = dish.name.replace(/ \((Large|Regular|Combo|Special)\)$/, "");
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return (
    <img
      className="dish-photo"
      src={"/dishes/" + slug + ".jpg"}
      alt={base}
      loading="lazy"
      decoding="async"
    />
  );
}

type Entry = Omit<Dish, "quantity" | "eta_minutes"> & {
  city: string;
  restaurant: string;
  rating: number;
  reasons: string[];
};
type Results = {
  items: Entry[];
  total: number;
  size: number;
  cities: string[];
};
const categories = [
  ["Biryani", "veg_dum_biryani"],
  ["Dosa", "masala_dosa"],
  ["Paneer", "kadai_paneer"],
  ["Noodles", "veg_hakka_noodles"],
  ["Chaat", "sprouts_chaat"],
  ["Roll", "chicken_kathi_roll"],
  ["Salad", "quinoa_salad"],
  ["Brownie", "chocolate_brownie"],
  ["Idli", "idli_sambar"],
  ["Pav", "pav_bhaji"],
  ["Jamun", "gulab_jamun"],
];
const paths = {
  Explore: "M12 3a9 9 0 1 0 .01 0 M16 8l-2.7 5.3L8 16l2.7-5.3z",
  Genie: "M10 4Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 4M19 2v6M16 5h6",
  Orders: "M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h6",
  Profile: "M12 3a4 4 0 1 0 .01 0M4 21a8 7 0 0 1 16 0",
  Cart: "M4 8h16l1 13H3zM8 10V6a4 4 0 0 1 8 0v4",
  Search: "M10 3a7 7 0 1 0 .01 0M15 15l6 6",
  Pin: "M12 22S4 14 4 9a8 8 0 0 1 16 0c0 5-8 13-8 13M12 6a3 3 0 1 0 .01 0",
  Exit: "M10 4H4v16h6M9 12h12M16 7l5 5-5 5",
  Logo: "M2 17h20M4 14a8 8 0 0 1 16 0M12 6V3M10 3h4M6 20h12",
};
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
function Catalogue({
  add,
  busy,
  version,
}: {
  add: (id: string) => void;
  busy: boolean;
  version?: number;
}) {
  const [page, setPage] = useState(1),
    [q, search] = useState(""),
    [city, choose] = useState(""),
    [data, show] = useState<Results>(),
    [error, fail] = useState("");
  const strip = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    fail("");
    const timer = setTimeout(async () => {
      try {
        const result = await (
          await api(
            "catalogue?" + new URLSearchParams({ q, city, page: String(page) }),
            undefined,
            "GET",
            controller.signal,
          )
        ).json();
        if (!controller.signal.aborted) show(result);
      } catch (e) {
        if (!controller.signal.aborted) fail((e as Error).message);
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, city, page, version]);
  function go(n: number) {
    setPage(n);
    top.current?.scrollIntoView({ block: "start" });
  }
  const pages = data ? Math.ceil(data.total / data.size) : 0;
  const pager = pages > 1 && (
    <div className="row pages">
      <button
        className="light"
        disabled={page === 1}
        onClick={() => go(page - 1)}
      >
        Prev
      </button>
      <select
        aria-label="Catalogue page"
        value={page}
        onChange={(e) => go(Number(e.target.value))}
      >
        {Array.from({ length: pages }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1} / {pages}
          </option>
        ))}
      </select>
      <button
        className="light"
        disabled={page >= pages}
        onClick={() => go(page + 1)}
      >
        Next
      </button>
    </div>
  );
  return (
    <div>
      <div className="hero">
        <div className="hero-content">
          <span className="eyebrow">TWIGGY PICKS</span>
          <h1>What sounds good?</h1>
          <div className="finder">
            <Icon name="Search" />
            <input
              type="search"
              maxLength={80}
              aria-label="Search catalogue"
              placeholder="Search food or kitchens"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                setPage(1);
              }}
            />
            <select
              aria-label="Filter city"
              value={city}
              onChange={(e) => {
                choose(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All cities</option>
              {data?.cities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
      <div className="row category-title">
        <h2>Pick a craving</h2>
        <div className="arrows">
          {[-1, 1].map((n) => (
            <button
              key={n}
              aria-label={n === 1 ? "Next categories" : "Previous categories"}
              onClick={() =>
                strip.current?.scrollBy({ left: n * 310, behavior: "smooth" })
              }
            >
              {n === 1 ? "→" : "←"}
            </button>
          ))}
        </div>
      </div>
      <div className="categories" ref={strip}>
        {categories.map(([label, file]) => (
          <button
            key={label}
            aria-pressed={q === label}
            onClick={() => {
              search(q === label ? "" : label);
              setPage(1);
            }}
          >
            <img alt="" src={"/dishes/" + file + ".jpg"} />
            {label}
          </button>
        ))}
      </div>
      <div className="row result-title" ref={top}>
        <h2 aria-live="polite">
          {data
            ? data.total.toLocaleString("en-IN") +
              (data.total === 1 ? " dish" : " dishes")
            : "Loading dishes…"}
        </h2>
        {(q || city) && (
          <button
            className="light"
            onClick={() => {
              choose("");
              search("");
              setPage(1);
            }}
          >
            Clear filters
          </button>
        )}
        {pager}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          {data?.total === 0 && <p>No dishes match these filters.</p>}
          <div className="dish-grid">
            {data?.items.map((d) => (
              <article key={d.id}>
                <div className="cover">
                  <DishPhoto dish={d} />
                  <b className="rating">★ {d.rating.toFixed(1)}</b>
                </div>
                <small>
                  <i className={"diet-dot " + d.veg_type} />
                  {d.veg_type} · {d.city}
                </small>
                <h3>{d.name}</h3>
                <span>{d.restaurant}</span>
                {d.allergens.length > 0 && (
                  <span>Contains {d.allergens.join(", ")}</span>
                )}
                <div className="row">
                  <strong>{money(d.price_paise)}</strong>
                  <button
                    disabled={busy || !!d.reasons.length}
                    onClick={() => add(d.id)}
                  >
                    Add
                  </button>
                </div>
                {d.reasons.length > 0 && (
                  <span className="reason">{d.reasons.join(" · ")}</span>
                )}
              </article>
            ))}
          </div>
          {pager}
        </>
      )}
    </div>
  );
}

function App() {
  const [all, showAll] = useState(true);
  const [active, set] = useState(sessionStorage.token ? "Explore" : "Sign in"),
    [profile, P] = useState(initial),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  const [cart, C] = useState<Cart>(),
    [preview, Q] = useState<Preview>(),
    [orders, O] = useState<Order[]>([]),
    [places, R] = useState<Place[]>([]),
    [menu, M] = useState<Dish[]>([]),
    [selected, S] = useState<Place>();
  const [turns, T] = useState<Turn[]>([]),
    [input, I] = useState(""),
    [progress, A] = useState("");
  const bag = useRef<HTMLElement>(null);
  const [bagVisible, setBagVisible] = useState(false);
  useEffect(() => {
    if (!bag.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setBagVisible(entry.isIntersecting),
      { rootMargin: "0px 0px -80px" },
    );
    observer.observe(bag.current);
    return () => observer.disconnect();
  }, []);
  const quantity = cart?.items.reduce((sum, d) => sum + d.quantity, 0) ?? 0;
  const bottom = useRef<HTMLDivElement>(null);
  const logged = !!sessionStorage.token;
  async function refresh() {
    C(await json("view_cart", {}));
    O(await json("history", {}));
  }
  async function run(task: () => Promise<void>) {
    if (busy) return;
    E("");
    B(true);
    try {
      await task();
    } catch (e) {
      E((e as Error).message);
    } finally {
      B(false);
      A("");
    }
  }
  useEffect(() => {
    if (!logged) return;
    const abort = new AbortController();
    run(async () => {
      P(await json("profile"));
      T(await json("conversation"));
      await refresh();
      R(await json("search_restaurants", { include_closed: true }));
    });
    listen("events", undefined, O, abort.signal).catch(() => {
      if (!abort.signal.aborted)
        E("Tracking disconnected. Reload to reconnect.");
    });
    return () => abort.abort();
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [turns, progress, active]);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(async () => {
      const creds = { email: f.get("email"), password: f.get("password") };
      const body = {
        city: f.get("city"),
        diet: f.get("diet"),
        address: f.get("address"),
        allergens: String(f.get("allergens") || "")
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean),
        budget: Number(f.get("budget")) || null,
        lat: f.get("lat") ? Number(f.get("lat")) : null,
        lng: f.get("lng") ? Number(f.get("lng")) : null,
      };
      if (logged) {
        await json("profile", body, "PUT");
        location.reload();
      } else {
        sessionStorage.token = (
          await json(
            active === "Sign in" ? "login" : "signup",
            active === "Sign in" ? creds : { ...creds, profile: body },
          )
        ).token;
        location.reload();
      }
    });
  }
  function change(path: string, args: object = {}) {
    run(async () => {
      Q(undefined);
      C(await json(path, args));
    });
  }
  function send(text: string) {
    if (!text.trim() || busy) return;
    run(async () => {
      I("");
      Q(undefined);
      A("Thinking…");
      const turn: Turn = { text, reply: "", trace: [] };
      T([...turns, turn]);
      await listen("chat", { text }, (e) => {
        if (e.type === "fallback") turn.mode = "local_fallback";
        if (e.type === "tool") A(e.value.replaceAll("_", " ") + "…");
        if (e.type === "result") {
          turn.trace.push(e.value);
          if (
            e.value.result?.items &&
            !e.value.error &&
            e.value.result.total_paise != null
          )
            C(e.value.result);
        }
        if (e.type === "reply") turn.reply = e.value;
        T([...turns, { ...turn }]);
      });
      await refresh();
    });
  }
  const form = (
    <form
      className="panel fields"
      key={active + JSON.stringify(profile)}
      onSubmit={submit}
    >
      <div>
        <h2>{active}</h2>
        {!logged && (
          <p>
            {active === "Sign in"
              ? "Welcome back. Your next meal is waiting."
              : "Tell us where to deliver and what you like."}
          </p>
        )}
      </div>
      {!logged && (
        <>
          <label>
            Email
            <input
              placeholder="you@example.com"
              autoComplete="email"
              type="email"
              name="email"
              required
            />
          </label>
          <label>
            Password
            <input
              placeholder="At least 8 characters"
              autoComplete={
                active === "Sign in" ? "current-password" : "new-password"
              }
              type="password"
              name="password"
              minLength={8}
              required
            />
          </label>
        </>
      )}
      {active !== "Sign in" && (
        <>
          <label>
            Delivery city
            <select name="city" defaultValue={profile.city}>
              {[
                "Bengaluru",
                "Delhi",
                "Mumbai",
                "Chennai",
                "Hyderabad",
                "Pune",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Delivery address
            <input required name="address" defaultValue={profile.address} />
          </label>
          <div className="row">
            {(["lat", "lng"] as const).map((k) => (
              <label key={k}>
                {k === "lat" ? "Latitude" : "Longitude"}
                <input
                  name={k}
                  type="number"
                  step="any"
                  placeholder="City centre"
                  defaultValue={profile[k] ?? ""}
                />
              </label>
            ))}
          </div>
          <label>
            Diet
            <select name="diet" defaultValue={profile.diet}>
              {["veg", "jain", "eggetarian", "nonveg"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Allergens, separated by commas
            <input
              name="allergens"
              placeholder="peanut, dairy"
              defaultValue={profile.allergens.join(", ")}
            />
          </label>
          <label>
            Order budget (₹)
            <input
              name="budget"
              type="number"
              min="1"
              defaultValue={profile.budget ?? ""}
              placeholder="Optional"
            />
          </label>
        </>
      )}
      <button disabled={busy}>
        {logged ? "Save profile and clear cart" : active}
      </button>
      {!logged && (
        <button
          type="button"
          className="light"
          onClick={() =>
            set(active === "Sign in" ? "Create account" : "Sign in")
          }
        >
          {active === "Sign in" ? "Create account" : "Back to sign in"}
        </button>
      )}
      {!logged && active === "Sign in" && (
        <div className="demo-access">
          <button
            type="button"
            className="chip"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { token } = await json("eval/token", {
                  city: "Bengaluru",
                  diet: "veg",
                  allergens: [],
                  budget: 500,
                  address: "Demo address, Bengaluru",
                });
                sessionStorage.token = token;
                location.reload();
              })
            }
          >
            Try demo
          </button>
          <p>
            Fresh vegetarian profile in Bengaluru with a ₹500 budget. Sign out
            to end this session.
          </p>
        </div>
      )}
    </form>
  );
  const brand = (
    <strong className="brand">
      <b>
        <Icon name="Logo" />
      </b>
      <span>
        twiggy<em>genie</em>
      </span>
    </strong>
  );
  const alert = error && (
    <div role="alert" onClick={() => E("")}>
      {error} ×
    </div>
  );
  if (!logged)
    return (
      <main className="welcome">
        <section className="welcome-art">
          {brand}
          <div className="welcome-copy">
            <span className="eyebrow">6 CITIES · 120 KITCHENS</span>
            <h1>
              Good food,
              <br />
              your way.
            </h1>
            <p>
              Explore 3,000 dishes or ask Genie to find a meal that fits your
              taste and budget.
            </p>
          </div>
        </section>
        <section>
          {alert}
          {form}
        </section>
      </main>
    );
  return (
    <>
      <header>
        {brand}
        <button className="delivery" onClick={() => set("Profile")}>
          <Icon name="Pin" />
          <span>
            <strong>{profile.city}</strong> · {profile.diet}
            <small>{profile.address || "Set delivery address"}</small>
          </span>
        </button>
        <nav>
          {(["Explore", "Genie", "Orders", "Profile"] as const).map((x) => (
            <button
              key={x}
              className={x === active ? "" : "light"}
              onClick={() => {
                if (x === "Explore") {
                  showAll(true);
                  S(undefined);
                }
                window.scrollTo(0, 0);
                set(x);
                E("");
              }}
            >
              <Icon name={x} />
              {x}
            </button>
          ))}
        </nav>
        <button
          className="bag-link"
          onClick={() =>
            bag.current?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          <Icon name="Cart" />
          Cart ({quantity})
        </button>
        <button
          title="Sign out"
          aria-label="Sign out"
          className="exit"
          onClick={() => {
            sessionStorage.removeItem("token");
            location.reload();
          }}
        >
          <Icon name="Exit" />
        </button>
      </header>
      {alert}
      <main className="workspace">
        <section className={active === "Explore" ? "discovery" : "panel"}>
          {active === "Explore" && (
            <div className="browse-tabs">
              <button
                className={all ? "" : "light"}
                onClick={() => showAll(true)}
              >
                All dishes
              </button>
              <button
                className={all ? "light" : ""}
                onClick={() => {
                  showAll(false);
                  S(undefined);
                }}
              >
                Nearby kitchens
              </button>
            </div>
          )}
          {active === "Profile" ? (
            form
          ) : active === "Genie" ? (
            <>
              <div className="thread">
                <h1>What sounds good?</h1>
                {!turns.length && (
                  <>
                    <p>
                      I’ll check nearby menus and show you the total before you
                      order.
                    </p>
                    {[
                      "Something spicy under ₹300",
                      "Find a dosa",
                      "Preview my cart",
                    ].map((x) => (
                      <button
                        className="chip"
                        key={x}
                        onClick={() =>
                          send(x === "Preview my cart" ? "Preview" : x)
                        }
                      >
                        {x}
                      </button>
                    ))}
                  </>
                )}
                {turns.map((t, i) => (
                  <article key={i}>
                    {!/^show\s*(?:desserts|data\s*set)[.!?]*$/i.test(
                      t.text.trim(),
                    ) &&
                      displayMessage(t.text) && (
                        <div className="bubble">{displayMessage(t.text)}</div>
                      )}
                    {t.trace.map((x, j) => (
                      <details key={j}>
                        <summary>
                          {x.error ? "!" : "✓"} {x.name.replaceAll("_", " ")}
                        </summary>
                        <p>{activitySummary(x)}</p>
                      </details>
                    ))}
                    {t.mode === "local_fallback" && (
                      <small>
                        Using basic ordering while the assistant is unavailable.
                      </small>
                    )}
                    <p>{displayMessage(t.reply)}</p>
                  </article>
                ))}
                {progress && <small>{progress}</small>}
                <div ref={bottom} />
              </div>
              <form
                className="row composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(input);
                }}
              >
                <input
                  aria-label="Message"
                  placeholder="Ask Genie…"
                  value={input}
                  onChange={(e) => I(e.target.value)}
                />
                <button disabled={busy}>Send</button>
              </form>
            </>
          ) : active === "Orders" ? (
            <>
              <h2>Your orders</h2>
              <p>Live simulation · delivery in 120 seconds</p>
              {!orders.length && "No orders yet."}
              {orders.map((o) => (
                <article key={o.order_id}>
                  <div className="photo-line">
                    {o.items.map((item) => (
                      <DishPhoto key={item.id} dish={item} />
                    ))}
                  </div>
                  <small>{o.status.replaceAll("_", " ")}</small>
                  <h3>
                    {o.items.map((i) => i.quantity + " × " + i.name).join(", ")}{" "}
                    · {money(o.total_paise)}
                  </h3>
                  <p>
                    {o.address}, {o.city} · {o.order_id}
                  </p>
                  {["PLACED", "ACCEPTED"].includes(o.status) && (
                    <button
                      onClick={() =>
                        run(async () => {
                          await json("cancel_order", { order_id: o.order_id });
                          Q(undefined);
                          await refresh();
                        })
                      }
                    >
                      Cancel order
                    </button>
                  )}
                </article>
              ))}
            </>
          ) : all ? (
            <Catalogue
              version={cart?.version}
              busy={busy}
              add={(id) => change("add_to_cart", { dish_id: id })}
            />
          ) : selected ? (
            <>
              <button className="light" onClick={() => S(undefined)}>
                ← Restaurants
              </button>
              <h2>{selected.name}</h2>
              {menu.map((d) => (
                <article className="row dish-row" key={d.id}>
                  <DishPhoto dish={d} />
                  <div>
                    <strong>{d.name}</strong>
                    <p>
                      {d.veg_type} · {d.eta_minutes} min · spice {d.spice_level}
                      /5
                      <br />
                      {d.allergens.join(", ")}
                    </p>
                  </div>
                  <button
                    disabled={busy || !selected.is_open}
                    onClick={() => change("add_to_cart", { dish_id: d.id })}
                  >
                    + {money(d.price_paise)}
                  </button>
                </article>
              ))}
            </>
          ) : (
            <>
              <h2>Nearby kitchens</h2>
              <form
                className="filters"
                onSubmit={(e) => {
                  e.preventDefault();
                  const args = Object.fromEntries(
                    new FormData(e.currentTarget),
                  );
                  run(async () =>
                    R(
                      await json("search_restaurants", {
                        ...args,
                        veg: !!args.veg,
                        max_price: Number(args.max_price) || null,
                        max_eta: Number(args.max_eta) || 600,
                        min_rating: Number(args.min_rating),
                        include_closed: true,
                      }),
                    ),
                  );
                }}
              >
                <input name="cuisine" placeholder="Cuisine" />
                <input name="dish" placeholder="Dish" />
                <input name="max_price" type="number" placeholder="Max ₹" />
                <input name="max_eta" type="number" placeholder="Max min" />
                <input
                  name="min_rating"
                  type="number"
                  step=".1"
                  placeholder="Min ★"
                />
                <label>
                  <input name="veg" type="checkbox" /> Veg
                </label>
                <button>Search</button>
              </form>
              {!places.length && <p>No matching kitchens.</p>}
              {places.map((r) => (
                <article className="row dish-row" key={r.id}>
                  <DishPhoto dish={r.match} />
                  <div>
                    <small>
                      ★ {r.rating} · {r.cuisine}
                    </small>
                    <h3>{r.name}</h3>From {money(r.from_paise)} ·{" "}
                    {r.eta_minutes} min
                  </div>
                  <button
                    className="chip"
                    onClick={() =>
                      run(async () => {
                        M(await json("get_menu", { restaurant_id: r.id }));
                        S(r);
                      })
                    }
                  >
                    {r.is_open ? "Menu →" : "Closed"}
                  </button>
                </article>
              ))}
            </>
          )}
        </section>
        <aside ref={bag} className="panel">
          <div className="row">
            <h2>{preview ? "Review order" : "Your cart"}</h2>
            <span className="count">{quantity}</span>
          </div>
          {profile.budget && (
            <small>{money(profile.budget * 100)} budget</small>
          )}
          {!cart?.items.length ? (
            <div className="empty">
              <div>
                <Icon name="Cart" />
              </div>
              <h3>Your cart is empty</h3>
              <p>Add a dish from Explore or ask Genie for a recommendation.</p>
              <button
                className="chip"
                onClick={() => {
                  set(active === "Genie" ? "Explore" : "Genie");
                  window.scrollTo(0, 0);
                }}
              >
                {active === "Genie" ? "Explore dishes" : "Ask Genie"}
              </button>
            </div>
          ) : (
            <>
              {cart.items.map((d) => (
                <article key={d.id}>
                  <div className="photo-line">
                    <DishPhoto dish={d} />
                    <h3>{d.name}</h3>
                  </div>
                  <div className="row">
                    <div>
                      <button
                        className="light"
                        disabled={busy}
                        onClick={() =>
                          change(
                            d.quantity === 1 ? "remove_from_cart" : "edit_cart",
                            d.quantity === 1
                              ? { dish_id: d.id }
                              : { dish_id: d.id, quantity: d.quantity - 1 },
                          )
                        }
                      >
                        −
                      </button>{" "}
                      {d.quantity}{" "}
                      <button
                        className="light"
                        disabled={busy}
                        onClick={() =>
                          change("edit_cart", {
                            dish_id: d.id,
                            quantity: d.quantity + 1,
                          })
                        }
                      >
                        +
                      </button>
                    </div>
                    {money(d.price_paise * d.quantity)}
                  </div>
                </article>
              ))}
              <h3 className="row">
                Total <span>{money(cart.total_paise)}</span>
              </h3>
              <p>
                {cart.eta_minutes} min estimated ·{" "}
                {profile.address || profile.city}
              </p>
              {preview && (
                <p>
                  {preview.extra_required
                    ? "Two approvals required above ₹2,000."
                    : "Confirm within five minutes."}
                </p>
              )}
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if (!preview) {
                      const q = await json("preview_order", {});
                      Q(q);
                      C(q);
                    } else {
                      Q(undefined);
                      const x = await json("place_order", {
                        confirmation_id: preview.confirmation_id,
                      });
                      Q(x.second_preview);
                      if (x.order) {
                        set("Orders");
                        await refresh();
                      }
                    }
                  })
                }
              >
                {!preview
                  ? "Preview order"
                  : preview.extra_required
                    ? "Approve amount"
                    : "Confirm and place order"}
              </button>
            </>
          )}
          <button
            hidden={!quantity}
            className="light"
            disabled={busy}
            onClick={() => change("clear_cart")}
          >
            Clear cart
          </button>
          <p className="note">
            Allergy filters use catalogue labels. Cross-contact information is
            unavailable.
          </p>
        </aside>
      </main>
      {!!quantity && !bagVisible && (
        <button
          className="mobile-cart"
          onClick={() =>
            bag.current?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          <span>
            {quantity} {quantity === 1 ? "item" : "items"} ·{" "}
            {money(cart!.total_paise)}
          </span>{" "}
          View cart →
        </button>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
