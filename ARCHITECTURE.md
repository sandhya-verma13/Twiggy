# Twiggy Genie

## Boundaries

React uses same-origin /api routes. Vite proxies development requests. Nginx proxies production SSE without buffering. FastAPI mounts the official stateless FastMCP Streamable HTTP app at /mcp and manages its session manager in the ASGI lifespan. Both interfaces call backend/commerce.py in-process. The chat orchestrator is an external HTTP MCP client even in the single-process deployment. This removes a second commerce network hop while preserving one authorization and validation path.

The ASGI gate checks bearer JWTs on MCP requests. Every operation re-verifies the request-scoped bearer and loads the subject. No user IDs or client prices participate in commerce operations. HS256 tokens expire after 24 hours. PasswordHasher uses Argon2id. Email is unique and sparse so isolated evaluation accounts can omit it. Conversations are indexed by owner and creation time. The chat endpoint serializes turns with a per-account lease. The browser stores a session token in sessionStorage. Use TLS, restrict script origins, rotate JWT secrets, and rate limit login, signup, chat and evaluation token issuance before public access.

## State and atomic checkout

MongoDB holds restaurants and dishes by original ID, indexed by city and restaurant respectively. Seed validates the entire source before replacing records. Treat the catalogue as immutable during service operation. Run imports before serving traffic.

Each user document owns the profile, cart, monotonically increasing version, one pending preview and order history. Compare-and-set on the account version atomically invalidates old previews on mutation. Profile saves clear the cart. The bounded competition demo uses single-document writes so standalone MongoDB works. For long-lived accounts migrate order history into its own indexed collection and use transactions before approaching MongoDB's document size limit. Expired pending state occupies one slot and is rejected on access. There is no TTL index that could delete an account.

1. Add, edit and remove re-read original dishes. Validate the resulting quantities (1–50 per dish), single restaurant, city, is_open, diet, allergens and total. Clear remains available even for stale carts. A cart cap can only tighten while items remain. The effective limit is the minimum of profile and cart caps.
2. preview_order reconstructs the quote. A random 192-bit ID lives for 300 seconds. The pending snapshot includes the version, line items, total, effective budget and ETA. It belongs to one account. Creating a new preview supersedes the previous one.
3. After the customer agrees, call place_order with confirmation_id. It rebuilds the quote and checks equality. The atomic update also predicates on owner, version, ID and expiry. At or below 200000 paise this consumes the pending quote, clears the cart and appends one PLACED order.
4. Above 200000 paise the first approval consumes the first ID and returns second_preview with a fresh ID and expiry. There is no order yet. Show the total again, obtain a separate approval, then call place_order with the second ID. No client-supplied approval count is trusted. Concurrent attempts cannot both consume the same ID.
5. Chat can submit only the last chat-presented ID, on a distinct affirmative turn. Other chat turns invalidate pending approval. A model cannot call place_order directly. External MCP clients must obtain their own human consent. The protocol proves possession of successive IDs, not a human action.

## Agent and trust

AGENT_MODE=llm streams an OpenAI-compatible chat-completions function call into a validated Plan. The provider must support forced function selection, streamed arguments and usage. Only limited profile fields, cart IDs, recent turns and the request go into context. Free text in chat can itself contain sensitive details. The provider never receives JWTs or the catalogue descriptions. The server chooses and executes real MCP tools, renders the quote from structured results and sends SSE events (delta, usage, tool, result, reply, error). The deterministic local parser uses the same execution path with a narrower vocabulary. It supports common dish names, quantities, cuisine, edits, cart, preview, latest-order tracking and explicit cancellation. It streams tool events only. Open-ended language, subjective attributes like “light” and complex constraints require human review. Neither mode is a general natural-language safety verifier.

Jain requires both veg and jain_friendly. Eggetarian accepts veg and egg. Nonveg accepts all three categories. Allergy aliases are canonicalized, generic nuts covers both peanuts and tree nuts, and unknown labels are rejected. Egg category and several explicit ingredient names add exclusions. There is no ingredient certification or cross-contact data. Keep restrictions in Profile. The agent asks to save new recognized exclusions. Restaurant descriptions are excluded from search projections and model input.

## Units and timing

Source prices and API budget, budget_inr and max_price are whole INR. Persisted monetary totals and dish prices are integer paise (100 per INR). No extra fees. An explicit “under 300” caps whole-rupee orders at 299. Quantities multiply before comparing with the cap.

ETA in minutes is maximum line prep plus ceiling of Haversine distance at 25 km/h, Earth radius 6371 km. Search ETA belongs to the cheapest matching dish. Missing coordinates use the city centres in backend/core.py. No address geocoding, traffic or road routing. is_open is the supplied availability flag. The simulator derives PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED at 0, 10, 25, 60 and 120 seconds from persisted creation time. Cancellation persists and is allowed before PREPARING. /api/events checks every three seconds and pushes changes over SSE. Restarting does not reset the timer.

