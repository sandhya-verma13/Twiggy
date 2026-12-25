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
async function api(
  path: string,
  data?: object,
  method = data ? "POST" : "GET",
  signal?: AbortSignal,
) {
  const r = await fetch("/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + sessionStorage.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    signal,
  });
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
  reasons: string[];
};
type Results = {
  items: Entry[];
  total: number;
  size: number;
  cities: string[];
};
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
    <div ref={top}>
      <h2>
        {data
          ? data.total.toLocaleString("en-IN") + " dishes"
          : "Loading dishes?"}
      </h2>
      <p>
        Browse every kitchen. Ordering depends on your delivery city and
        profile.
      </p>
      <div className="row catalogue-search">
        <input
          type="search"
          maxLength={80}
          aria-label="Search catalogue"
          placeholder="Dish, restaurant or ID"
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
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          {pager}
          {data?.total === 0 && <p>No dishes match these filters.</p>}
          <div className="dish-grid">
            {data?.items.map((d) => (
              <article key={d.id}>
                <DishPhoto dish={d} />
                <small>
                  {d.id} ? {d.veg_type} ? {d.city}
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
                  <span className="reason">{d.reasons.join(" ? ")}</span>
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
  const [agent, setAgent] = useState("");
  const [active, set] = useState(sessionStorage.token ? "Genie" : "Sign in"),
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
    [progress, A] = useState(""),
    [delta, D] = useState("");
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
      setAgent((await json("agent")).label);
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
      D("");
      A("Thinking…");
      const turn: Turn = { text, reply: "", trace: [] };
      T([...turns, turn]);
      await listen("chat", { text }, (e) => {
        if (e.type === "provider") setAgent(e.value);
        if (e.type === "fallback") turn.mode = "local_fallback";
        if (e.type === "delta") D((s) => s + e.value);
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
      <h2>{active}</h2>
      {!logged && (
        <>
          <label>
            Email
            <input type="email" name="email" required />
          </label>
          <label>
            Password
            <input type="password" name="password" minLength={8} required />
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
      <b>✦</b> twiggy <em>genie</em>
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
        <section>
          {brand}
          <h1>
            Good food,
            <br />
            your way.
          </h1>
          <p>Discover local kitchens with your diet and budget in mind.</p>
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
        <nav>
          {["Genie", "Explore", "Orders", "Profile"].map((x) => (
            <button
              key={x}
              className={x === active ? "" : "light"}
              onClick={() => {
                if (x === "Explore") {
                  showAll(true);
                  S(undefined);
                }
                set(x);
                E("");
              }}
            >
              {x}
            </button>
          ))}
        </nav>
        <button
          className="light"
          onClick={() => {
            sessionStorage.removeItem("token");
            location.reload();
          }}
        >
          Sign out
        </button>
      </header>
      {alert}
      <main>
        <section className="panel">
          <small>
            ⌖ {profile.city} · {profile.diet}{" "}
            {profile.budget && " · " + money(profile.budget * 100) + " limit"}
          </small>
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
                <small>{agent}</small>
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
                      "Show desserts",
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
                    <div className="bubble">{t.text}</div>
                    {t.trace.map((x, j) => (
                      <details key={j}>
                        <summary>
                          {x.error ? "!" : "✓"} {x.name.replaceAll("_", " ")}
                        </summary>
                        <pre>
                          {JSON.stringify(
                            { input: x.args, output: x.result },
                            null,
                            2,
                          )}
                        </pre>
                      </details>
                    ))}
                    {t.mode === "local_fallback" && (
                      <small>
                        Local rules used because OpenAI credits were
                        unavailable.
                      </small>
                    )}
                    <p>{t.reply}</p>
                  </article>
                ))}
                {progress && <small>{progress}</small>}
                {delta && (
                  <details>
                    <summary>Model request</summary>
                    <pre>{delta}</pre>
                  </details>
                )}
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
        <aside className="panel">
          <small>YOUR BAG · {cart?.items.length || 0}</small>
          <h2>{preview ? "Review order" : "Live cart"}</h2>
          {!cart?.items.length ? (
            <p>Add a dish from Explore or ask Genie for a recommendation.</p>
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
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
