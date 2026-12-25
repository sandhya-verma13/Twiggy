# Twiggy Genie architecture

A customer can order through the website, chat with Genie or use an external MCP client. All three paths reach the same Python functions for prices, eligibility and checkout. **The model interprets a request. The server decides whether it can be fulfilled. The customer approves the order.**

## 1. How the parts fit together

```mermaid
flowchart TD
    Browser["Customer in a browser"] --> Web["React web app"]
    Web -->|Browse and edit cart| API["FastAPI REST routes"]
    Web -->|POST /api/chat| Agent["Genie agent"]
    Agent <-->|Request and structured intent| Model["Ollama with Qwen3 or another configured provider"]
    Agent -->|Authenticated tool calls| MCP["MCP server at /mcp"]
    Client["External MCP client"] -->|Bearer token| MCP
    API --> Commerce["Shared commerce functions"]
    MCP --> Commerce
    Commerce <-->|Profiles, menu, cart and orders| DB[("MongoDB")]
    Agent -->|Save conversation| DB
    Agent -->|Stream replies and tool results| Web
    DB --> Tracker["Order status simulator"]
    Tracker -->|GET /api/events| Web
```

The boxes show responsibilities. FastAPI, Genie, the MCP server and the simulator run in one Python process. MongoDB and Ollama run separately. Vite proxies API requests in development. Nginx serves the built frontend in Docker.

| Component | What it does | Where to look |
| --- | --- | --- |
| Browser | Shows menus, chat, tool activity, the cart and tracking | [React application](frontend/src/main.tsx) |
| API | Authenticates users, serves catalogue pages and streams updates | [Routes](backend/main.py) and [accounts](backend/auth.py) |
| Genie | Parses the message, decides when to clarify and calls tools over HTTP | [Agent](genie_agent/chat.py) and [MCP client](genie_agent/client.py) |
| Language model | Turns a sentence into a structured intent such as a dish and quantity | [Provider selection](genie_agent/provider.py) and [Ollama adapter](genie_agent/ollama.py) |
| MCP server | Publishes typed tools over Streamable HTTP | [Server](mcp_server/server.py) |
| Commerce | Recalculates prices, checks restrictions and updates the order | [Commerce functions](backend/commerce.py) |
| Database | Stores catalogue records, customer state and conversations | [Seed script](scripts/seed.py) and [database access](backend/core.py) |

## 2. Follow one order

Suppose a customer in Bengaluru has a vegetarian profile and a ₹500 limit. Restaurant `R001` lists Mysore Masala Dosa `D0001` at ₹343.

1. **“Order a Mysore Masala Dosa.”** Genie searches eligible kitchens. If the customer selects D0001, the server reads its price and checks the entire cart. For one serving, the preview shows ₹343. No order exists yet.
2. **“Make it two.”** The proposed total is ₹686. The server rejects the edit because it exceeds ₹500. The original serving stays in the cart.
3. **“Preview my cart.”** Genie requests a fresh quote. The server binds a new confirmation ID to this customer, cart version, item list and total.
4. **“Yes.”** Genie sends the approved ID to `place_order`. The server checks the quote again, creates one order and empties the cart in a single write.
5. **Open Orders.** The app receives status changes through server-sent events (SSE). Reloading the page preserves progress.

A vague request such as “something nice” produces a clarifying question. A request for a milder replacement checks the same kitchen’s menu. The replacement must have a lower spice level and satisfy the original quantity, diet, allergy and budget constraints.

## 3. What MongoDB stores

There are four collections. A cart, pending approval and order history are embedded in each user record.

| Collection | Main fields | Relationships and indexes |
| --- | --- | --- |
| `restaurants` | Original ID, name, city, cuisine, coordinates, rating, opening flag | One restaurant has 25 dishes. Indexed by city. |
| `dishes` | Original ID, restaurant ID, name, price in paise, diet labels, allergens, spice level, preparation time | `restaurant_id` points to a restaurant. Indexed by restaurant ID. |
| `users` | Random ID, optional email and password hash, profile, cart, version, pending quote, approval state, orders | Unique sparse email index allows demo users without email. The authenticated ID selects the owner. |
| `conversations` | User ID, timestamp, message, reply, tool trace, mode and usage | One record per turn. Indexed by user ID and creation time. |

```mermaid
erDiagram
    RESTAURANTS ||--|{ DISHES : offers
    USERS ||--o{ CONVERSATIONS : owns
    USERS ||--|| CART : embeds
    USERS ||--o| PENDING_QUOTE : embeds
    USERS ||--o{ ORDERS : embeds
    CART ||--o{ CART_LINES : contains
    DISHES ||--o{ CART_LINES : identifies
```

The diagram shows logical relationships. A cart maps dish IDs to quantities. Each order keeps a snapshot of its purchased items, total, delivery details and creation time. The [seed script](scripts/seed.py) validates counts, prices and references before replacing catalogue records by their original IDs.

## 4. How checkout prevents duplicate orders

```mermaid
flowchart TD
    Start["preview_order"] --> Quote["Show items, total and ETA"]
    Quote --> Consent{"Customer says yes?"}
    Consent -->|No| Wait["No order"]
    Consent -->|Yes| Check{"ID valid, unexpired and quote unchanged?"}
    Check -->|No| Retry["Reject and request a fresh preview"]
    Check -->|Yes| Extra{"Above INR 2000 and first approval?"}
    Extra -->|Yes| Second["Consume first ID and show second preview with new ID"]
    Second --> Consent
    Extra -->|No| Commit["Atomically consume ID, save order and clear cart"]
```

- **Five-minute expiry.** Each preview has a random 192-bit ID. A newer preview supersedes the old one. Changing the cart or profile invalidates the pending quote.
- **One successful write.** MongoDB checks the owner, version, confirmation ID and expiry on the update. If two calls race, only one can consume that version. A failed update requires a fresh review.
- **Two approvals above ₹2,000.** The first approved call returns `second_preview` without creating an order. The second approval uses a different ID. Exactly ₹2,000 requires one approval.
- **Consent boundary.** Chat accepts an explicit affirmative reply for a preview it presented. External MCP clients must display the quote and collect consent themselves. A valid ID alone cannot prove a person clicked a button.

## 5. How restrictions are enforced

| Check | Server behavior |
| --- | --- |
| Identity | Argon2id hashes passwords. JWTs expire after 24 hours. The transport checks the bearer token and tools verify the caller again. |
| Availability | The full catalogue is browsable. Adding a dish requires an open restaurant in the delivery city. A cart holds one restaurant and 1–50 units per dish. |
| Diet | Vegetarian accepts veg. Jain also requires `jain_friendly`. Eggetarian accepts veg and egg. Non-veg accepts all three categories. |
| Allergens | Aliases map to canonical labels. Generic nuts covers peanuts and tree nuts. Unknown labels are rejected. Cross-contact information is unavailable. |
| Price | The server reads prices from MongoDB. It multiplies by quantity before checking the tightest profile or cart limit. Saving a profile clears the cart. |
| Untrusted content | Restaurant descriptions are omitted from model context and search projections. The model cannot supply prices or authorize checkout. |

The agent sends the request, selected profile fields, cart IDs and recent turns to the configured interpreter. Ollama uses local structured generation. Local rules require no model. Cloud modes can send chat content to an external provider. The model input excludes authentication headers and stored password hashes.

## 6. Prices, delivery estimates and tracking

Budgets and price filters use whole rupees. The seed converts source rupees to integer paise by multiplying by 100. For example, ₹343 is 34,300 paise. The demo adds no fees.

**Estimated minutes = longest dish preparation time + rounded-up travel minutes.** Travel uses the Haversine distance between coordinates, an Earth radius of 6,371 km and a speed of 25 km/h. Missing customer coordinates default to the city centre. Search shows the estimate for the cheapest matching dish. Traffic and road routing are excluded.

The simulator uses elapsed time since the saved order timestamp. It advances through `PLACED` (0 s), `ACCEPTED` (10 s), `PREPARING` (25 s), `OUT_FOR_DELIVERY` (60 s) and `DELIVERED` (120 s). Cancellation is allowed before preparation. The tracking stream checks every three seconds and pushes changes.

## 7. Design trade-offs

| Decision | Benefit | Limitation and next step |
| --- | --- | --- |
| One FastAPI process with shared commerce code | REST and MCP enforce identical rules. Local setup is simple. | Components scale together. Split services if traffic requires independent scaling. |
| Embed checkout state and orders in the user document | One atomic update works on standalone MongoDB. | History grows toward MongoDB’s document size limit. Move older orders into a separate collection before production scale. |
| Run Qwen3 locally through Ollama | No cloud credentials or per-token provider fees. | CPU inference adds latency and can misread intent. Compare the [measured runs](README.md#evaluation-results) before choosing a mode. |
| Derive progress from timestamps and push it over SSE | Tracking survives restarts without a background worker. | Each open stream reads periodically. At high concurrency, use shared event delivery. |
| Issue isolated demo accounts | Reviewers can test without sharing passwords or carts. | Accounts persist after the browser closes. Limit issuance and define a retention policy before public use. |

## 8. Interfaces and verification

The required entry points are `POST /api/eval/token` and Streamable HTTP at `/mcp`. The eight required tool names are `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`.

See the [tool reference](README.md#tool-reference), [live integration tests](tests/test_live.py), [MCP Inspector check](scripts/inspector.mjs) and [browser isolation test](frontend/tests/demo.spec.ts).
