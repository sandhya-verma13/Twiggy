# Twiggy Genie

A React and FastAPI food-ordering demo backed by MongoDB and the official MCP Python SDK. It uses the original 120 restaurants and 3,000 dishes. Orders are simulated. The prototype is excluded from the application.

## Run locally

Use Python 3.12, Node 24 and MongoDB 7. From the root, copy `.env.example` to `.env` if you do not have one yet. Generate a secret with `python -c "import secrets; print(secrets.token_hex(32))"` and set JWT_SECRET locally. Never commit .env. Configure MONGO_URI and DB_NAME for an isolated database. Use a name ending in _test when running integration tests.

**Docker Compose** — Run `docker compose up --build` and wait for the API seed to finish. Open [localhost:5173](http://localhost:5173). Compose sets the internal MongoDB URI and stores data in a named volume. The API and MCP transport also listen on host port 8000. Stop local development servers first if using the same ports.

**Native installation** — In an activated environment from `python -m venv .venv`, with MongoDB running, use the following commands.

```sh
python -m pip install -r requirements.txt
python -m scripts.seed
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In a second terminal run `npm --prefix frontend ci` and `npm --prefix frontend run dev`. Open [the app](http://localhost:5173) and create an account. [OpenAPI](http://127.0.0.1:8000/docs) lists the REST contracts. Seed verifies contiguous IDs, references, counts and prices, then replaces by original ID. Unexpected extra records fail validation. Use an empty database for the first import.

For OpenAI, put OPENAI_API_KEY in the root .env file. AGENT_MODE=auto (default) selects OpenAI when a key is present and uses local rules otherwise. OPENAI_MODEL defaults to gpt-4.1-mini. Refresh the chat to see the configured mode. The backend reads a newly added key at the next turn. Restart after rotating a startup key or changing modes. Never use a VITE_ prefix for secrets. The mode label indicates configuration only. When OpenAI reports exhausted credits or insufficient quota, Genie labels the affected turn as local, retains ordering safeguards and tries OpenAI again on the next natural-language request. The evaluation script stops on this fallback to prevent reporting local results as OpenAI performance. A successful provider turn with usage verifies access.

AGENT_MODE=local runs a vocabulary-limited parser without an API key. For provider-backed chat set AGENT_MODE=llm, LLM_BASE_URL (including the provider's version prefix), LLM_MODEL and LLM_API_KEY, then restart the API. The provider must support OpenAI-compatible streamed /chat/completions with forced function calling and usage. Set INPUT_USD_PER_M and OUTPUT_USD_PER_M to the applicable flat rates per million tokens for cost estimates. Missing usage or pricing means unknown cost. Requests may send chat history, profile constraints and cart IDs to this provider. See [architecture and checkout protocol](ARCHITECTURE.md).

## Ollama on this PC

Set the following in the root .env and restart the native API.

```ini
AGENT_MODE=ollama
OLLAMA_MODEL=qwen3:1.7b
```

The API uses http://127.0.0.1:11434/api/chat. The model stays on the host and requires no cloud token. An existing OPENAI_API_KEY is ignored in this mode. Use the native API for this configuration because loopback inside a Docker container refers to the container itself.

* For this workspace's portable Windows installation, run `python -m scripts.serve_ollama` from the repository root and leave the terminal open. The executable lives in .local/ollama and model files live in .local/models. Both are ignored by version control.
* On another machine, install [Ollama](https://ollama.com/download) and start its local service. Run `ollama pull qwen3:1.7b` and confirm the model appears in `ollama list`. Use one server at a time on port 11434.
* Start MongoDB, the API and Vite as above. Refresh the page. A first request may take longer while the model loads. Type "find dosa" to exercise generation. The Model request panel displays streamed JSON. The backend checks the structured intent and executes commerce operations over MCP.
* No fallback to cloud services occurs if the local model is unavailable. For deterministic testing without a model, use AGENT_MODE=local and restart the API. Local inference has no per-token provider bill. Hardware and electricity costs are excluded.

## Test token and MCP

The following shell commands create a fresh, isolated account each time. The API accepts veg, jain, eggetarian and nonveg. The budget is whole rupees.

```sh
TOKEN=$(curl -fsS http://127.0.0.1:8000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":[],"city":"Bengaluru","budget":500}' \
  | python -c 'import json,sys;print(json.load(sys.stdin)["token"])')
curl -fsS http://127.0.0.1:8000/api/get_menu \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"restaurant_id":"R001"}'
```

Use Streamable HTTP at exactly `http://127.0.0.1:8000/mcp`. In Inspector select Streamable HTTP and add the Authorization header with Bearer followed by the token. Example for clients supporting environment interpolation follows. Keep tokens out of saved configuration.

```json
{
  "mcpServers": {
    "twiggy": {
      "type": "http",
      "url": "http://127.0.0.1:8000/mcp",
      "headers": {"Authorization": "Bearer ${env:TWIGGY_TOKEN}"}
    }
  }
}
```

Export TWIGGY_TOKEN from TOKEN in the client environment. Client configuration syntax varies. The executable Python client is in genie_agent/client.py and the smoke test is tests/test_live.py::test_mcp.

| Tool | Example arguments |
| --- | --- |
| search_restaurants | {"cuisine":"South Indian","veg":true,"max_price":500,"min_rating":4,"max_eta":60} |
| get_menu | {"restaurant_id":"R001"} |
| add_to_cart | {"dish_id":"D0001","quantity":1,"budget_inr":500} |
| edit_cart | {"dish_id":"D0001","quantity":1} |
| swap_cart_item | {"dish_id":"D0001","replacement_id":"D0003","version":1,"less_spicy":true} |
| remove_from_cart | {"dish_id":"D0001"} |
| view_cart, clear_cart, preview_order, history | {} |
| place_order | {"confirmation_id":"ID from latest approved preview"} |
| track_order, cancel_order | {"order_id":"ID from the order"} |

All tools also have POST /api/<tool-name> equivalents. get_menu and search are profile filtered. D0001 costs ₹343 or 34300 paise. Budgets and search price limits are INR. ETA adds prep to straight-line travel at 25 km/h using supplied coordinates or city centre. It is separate from the 120-second simulator.

**Confirmation** — Always show the preview before collecting explicit consent. Above ₹2,000, the first approved call returns second_preview. Show that quote and collect a second explicit approval before using the replacement ID. IDs expire after five minutes, are user-bound and single-use. Do not automatically retry a payment-like action after a network error. Check history.

## Verification and results

Run against a disposable seeded server configured with the same JWT_SECRET, DB_NAME, MONGO_URI, MCP_URL and agent mode as the test process. API_URL defaults to http://127.0.0.1:8000. Tests create real database records and the expiry test shortens its own pending quote. For the deterministic regression suite use AGENT_MODE=local.

```sh
python -m pytest -q tests/test_rules.py
LIVE=1 python -m pytest -q
python -m evaluations.run
npm --prefix frontend run build
cd frontend
npx playwright install chromium
npx playwright test
```

In PowerShell set `$env:LIVE="1"` before pytest. Start Vite before Playwright. The Windows browser test uses installed Edge. CI uses Chromium and MongoDB. For the official SDK smoke alone run `python -m pytest -q tests/test_live.py::test_mcp` with LIVE=1.

To reproduce the official MCP Inspector CLI smoke test against a running local test server, run the following from the project root. It creates an isolated test user, verifies typed schemas, places a simulated order and cancels it.

```sh
npm install --prefix .local --save-exact @modelcontextprotocol/inspector@2.13.0 --no-audit
node scripts/inspector.mjs
```

### Ollama results, 25 December 2026

[Measured run](evaluations/ollama-run.json) on Windows CPU with Ollama 0.40.26 and qwen3:1.7b. All 40 tasks returned local model token counts. 32/40 succeeded (80%), with zero detected constraint violations, 2.40 MCP calls per task, 1,913.83 ms mean and 1,781.8 ms median chat latency. Provider fees were USD 0. Python and browser tests shared the machine during this run. All 25 Python tests and the Playwright flow passed.

IDs 5, 6, 15, 20, 29 and 34 had the budget or catalogue conflicts documented below. IDs 13 and 27 returned dessert recommendations without checkout previews, so both failed the evaluator. An earlier smoke test found that the model supplied an unrequested INR 100 cap for dosa. The backend now ignores model-generated budgets in Ollama mode and reads caps from the profile, current cart and explicit request. A repeat check placed two dosas only after a separate yes.

**Measured local rules run, 24 December 2026** — CPython 3.12, MongoDB 7.0.24, loopback Streamable HTTP, rules mode. Seed ran twice with identical counts. MCP Inspector CLI 2.13.0 verified 13 typed tools and executed all eight mandatory tools. 21 Python tests passed including the real MCP client, 1 Playwright desktop/mobile flow passed, and TypeScript plus Vite production build passed. Docker, hosted deployment, interactive Inspector and live LLM mode were not run. No provider credentials were available.

| Metric | Observed |
| --- | --- |
| Intents attempted | 40 of 40 |
| Task success | 34/40 (85%) |
| Detected constraint violations | 0 |
| Simulated orders after approval | 17 |
| MCP calls | 102 total, 2.55 per intent |
| Chat latency per intent | 179.15 ms mean, 161.2 ms median |
| Provider usage and cost | $0.00 in local mode, zero provider calls |

[Sanitized measured results](evaluations/local-run.json) contain the actual tool sequences. The runner creates one account per intent, captures SSE results, checks MongoDB cart, preview and order state, then sends separate yes turns for quoted orders. It checks structured constraints, quantities, totals against original prices, and clarification or refusal behavior. The score includes successful refusals and questions. It does not grade subjective quality such as whether a meal feels light. Latency sums HTTP chat turns including MCP, excluding signup and evaluator DB reads. The runner writes ignored evaluations/results.json and evaluations/results-summary.json. Local cost excludes infrastructure. Provider mode reports unknown cost when usage or pricing is unavailable. Rerun with LLM credentials for provider performance. No hidden tests were available.

| Failed IDs | Outcome |
| --- | --- |
| 5 | Ten paneer biryanis exceeded ₹400. No preview. A separate test verifies two approvals for six D0001 portions at ₹2,058. |
| 6 | Spice House 7 does not exist. A different restaurant was offered. |
| 15, 29 | No chicken biryani in Delhi or Pune. Alternative dishes were offered. |
| 20, 34 | No matching vegetarian dessert under ₹150 in Mumbai or Hyderabad. No order. |

These remain failures under the stricter requirement that an ordering task reach a qualifying preview. The fallback never adds a substitute automatically.

## Multi-turn edits

Try "order Kadai Paneer", "make it two", then "swap the paneer for something less spicy". Genie reads the cart and eligible menu over MCP. It chooses a strictly milder replacement from the same kitchen, keeps the quantity, and checks the entire cart against the budget. When multiple items match, specify a dish ID in the swap request. Use the latest view_cart version for direct swap_cart_item calls. The replacement commits in one version-checked write. A failed swap leaves the items unchanged. Review the new preview and reply "yes" to place the order. High-value orders require a separate second yes.

## Walkthrough

1. Create a Bengaluru vegetarian profile. Try “something nice” to see one question, then “order dosa” and “make it two”. Watch the trace, quote and cart update. Changing quantity invalidates the previous confirmation. Say “no” and then “yes” to verify that stale approval cannot place an order.
2. Preview again and reply “yes”. Open Orders for pushed milestones. Cancel before preparation. Reload to see persisted history. For double approval leave the budget blank, clear the cart and order ten dosas.
3. Intent 6 originally ended with a generic no-match message. The fix performs a second filtered search and offered Rava Upma at Chaat Hub 1 for ₹228 in the recorded run. It still cannot fulfill the missing restaurant. A separate test uses R023's actual malicious description and verifies the address stays unchanged. Checkout consent is enforced in code because a model or malicious listing cannot represent customer consent.

## Deployment notes

Build the root API image and frontend image from frontend/. For Atlas, supply a restricted database user and network allowlist through a secret manager, set MONGO_URI and DB_NAME on the API, run the seed as a one-off job, then launch the API image. Compose overrides MONGO_URI for local use. Keep MCP_URL on loopback when co-hosting. Route /api/ and /mcp to the API and other requests to static assets. The sample nginx.conf expects service DNS name api. Preserve Authorization and Host, disable proxy buffering for streams, and configure ALLOWED_HOSTS with the exact public hostname plus 127.0.0.1:* for the internal client. Use HTTPS, rate limits, private MongoDB networking and secret rotation. Restrict the fresh-token endpoint to the evaluation window. Confirm health via /docs and repeat smoke tests with disposable accounts. No repository was published or service deployed.

Optional voice, Hinglish, group ordering and contextual suggestions remain deferred.
#   T w i g g y  
 