# Competition requirements (from supplied brief)
Build Commerce API, remote Streamable HTTP MCP server and Genie web agent using the same tools. Seed original catalogue. Streaming chat, visible tool calls, live cart.

## Required contract
POST /api/eval/token accepts {"diet":"veg|jain|eggetarian|nonveg","allergens":[],"city":"Bengaluru","budget":500} (diet is one of the four values) and creates a fresh user, returns {"token":"..."}. Token works as bearer on /mcp. Public GitHub repository created after brief unlock. README explains test token.

Exact tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order (confirmation id), place_order (requires valid unexpired confirmation id), track_order, cancel_order. Typed inputs and outputs; verify in a real MCP client.

M1: signup/login, profile address, diet, allergens, default budget; per-user carts/orders.
M2: cuisine, veg, price, rating, ETA filters; ETA = prep + distance-based travel; menus, carts; closed restaurants cannot take orders; simulator PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.
M3: authenticated remote MCP and confirmation flow.
M4: multi-turn edits, one clarifying question when ambiguous, show preview and wait for yes.
M5: code-enforced allergy/diet rules, ask again above INR 2000, ignore catalogue prompt injection. Hidden tests include budget traps.
M6: at least 25 sample intents end-to-end; report task success, constraint violations, average tool calls, latency and cost; actual results in README.
G1: streaming and readable tool trace. G2: preference memory. G3: pushed live tracking.
Bonus: voice, Hinglish, group orders, time/weather suggestions.

## Rubric
Auth 10; Commerce 15; MCP 20; Agent 20; Guardrails 15; Evals 10; Engineering 10; bonus +30. Hidden tests: 15 ordering tasks. Walkthrough: why confirmation lives in code, ask versus act, one actual eval failure and fix.
