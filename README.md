# Twiggy Genie

Twiggy Genie is a food-ordering demo that lets you browse menus, build a cart in conversation and track a simulated delivery. The web app and external Model Context Protocol (MCP) clients share the same ordering rules.

**3,000 dishes · 120 restaurants · 6 cities · 13 MCP tools**

[Quick start](#quick-start) · [Deploy](#vercel-deployment) · [Local AI with Ollama](#local-ai-with-ollama) · [API and MCP](#api-and-mcp) · [Evaluation results](#evaluation-results) · [Architecture](ARCHITECTURE.md)

## Reviewer guide

**Local demo** ? [Open Twiggy Genie](http://localhost:5173) after [starting the services](#quick-start). A public deployment URL has not been verified. The localhost link only works on the machine running the app.

### Test logins

- **Try demo** opens a fresh Bengaluru account with a vegetarian diet, no saved allergens and a budget of INR 500. No password is required. Each visit through this button creates a separate account. Sign out or close the tab to discard the browser session.
- **Create account** lets you test signup and returning-user login. Use a unique test email, a password of at least eight characters and a fictional address. Sign out, then sign in with the same credentials to check saved preferences and order history.
- **API and MCP reviewers** can [create an isolated bearer token](#create-an-isolated-test-account). Never put the token in a public issue, screenshot or saved client configuration.

### Feature status

| Requirement | Status | How to verify |
| --- | --- | --- |
| M1 ? Auth and profiles | Implemented | Sign up, sign out and sign back in. Compare two demo sessions. |
| M2 ? Commerce | Implemented | Search the catalogue, change quantities and follow a simulated order. |
| M3 ? MCP | Verified locally | [Inspector smoke test](#mcp-inspector-smoke-test) checks schemas and calls all eight required tools. |
| M4 ? Genie | Implemented with known limitations | [Try an order](#try-an-order) and compare the [recorded failures](#what-failed). |
| M5 ? Guardrails | Tested locally | [Integration tests](tests/test_live.py) cover restrictions, expiry, replay, races and two approvals. |
| M6 ? Evaluation | 40 intents per run | [Ollama and local rules results](#evaluation-results) include failures, usage and latency. |

See [Architecture](ARCHITECTURE.md) for the system diagram, database relationships, checkout decisions and design trade-offs. See the [AI usage log](#ai-usage-log) for development assistance and runtime model behavior.

## What you can do

- **Personalize orders.** Save a delivery address, diet, allergens and default budget. Each account has its own cart, conversations and orders.
- **Explore menus.** Browse all dishes or filter nearby kitchens by cuisine, vegetarian options, price, rating and delivery time. The catalogue explains why some items cannot be ordered.
- **Order in conversation.** Ask Genie for a meal, change quantities or swap a dish. Follow the tool calls and cart updates as they happen.
- **Review and track.** Approve an itemized preview, follow the order through five delivery stages or cancel before preparation begins.

> Orders and delivery are simulated. Allergy checks use catalogue labels and selected ingredient names. The dataset does not establish cross-contact safety.

## Quick start

Choose **Docker Compose** for a self-contained demo with local rules. Choose **[native setup with Ollama](#local-ai-with-ollama)** to run a language model on your computer. Both options use the same ports.

### Configure the environment

From the repository root, copy [.env.example](.env.example) to `.env` if you do not already have one. Generate a signing secret with Python or a password manager.

```sh
python -c "import secrets; print(secrets.token_hex(32))"
```

Paste the generated value into `JWT_SECRET` in `.env`. Keep secrets out of Git and browser-facing `VITE_` variables.

### Start with Docker Compose

Set `AGENT_MODE=local` in `.env`, then run the following command with Docker Compose installed.

```sh
docker compose up --build
```

Compose starts MongoDB, imports the catalogue and serves the app. Wait for the API to finish starting, then open [Twiggy Genie](http://localhost:5173) and create an account. Run `docker compose down` to stop the services. The named MongoDB volume retains your data.

| Service | Local address |
| --- | --- |
| Web application | [localhost:5173](http://localhost:5173) |
| Interactive API documentation | [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) |
| MCP Streamable HTTP | `http://127.0.0.1:8000/mcp` |

## Local AI with Ollama

This setup uses Python 3.12, Node.js 24, MongoDB 7 and [Ollama](https://ollama.com/download). Run the API on the host so it can reach Ollama at `127.0.0.1:11434`. Inside the API container, that address refers to the container itself.

### 1. Start the model

Start MongoDB and Ollama, then download the model once and verify that it appears in the list.

```sh
ollama pull qwen3:1.7b
ollama list
```

For an existing portable Windows installation with the executable in `.local/ollama` and model files in `.local/models`, run `python -m scripts.serve_ollama` instead. Keep that terminal open. The portable installation is excluded from Git.

### 2. Configure the backend

Keep the signing secret from [environment setup](#configure-the-environment). For a standard local MongoDB installation, use these settings in `.env`. Preserve your existing URI if MongoDB runs on another port.

```ini
MONGO_URI=mongodb://127.0.0.1:27017
DB_NAME=twiggy
MCP_URL=http://127.0.0.1:8000/mcp
AGENT_MODE=ollama
OLLAMA_MODEL=qwen3:1.7b
```

Create a virtual environment with `python -m venv .venv`. Activate it with `.\.venv\Scripts\Activate.ps1` in PowerShell or `source .venv/bin/activate` in Bash. Then run these commands from the repository root.

```sh
python -m pip install -r requirements.txt
python -m scripts.seed
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

The seed script validates counts, dish prices and restaurant references. It preserves the original IDs and can be rerun without duplicating records. Use a dedicated database because the script rejects unexpected catalogue records.

### 3. Start the frontend

In another terminal, run these commands from the repository root.

```sh
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open [Twiggy Genie](http://localhost:5173). Open Genie, send `Find a dosa` and expand the search step to see the result count. The first request may take longer while the model loads.

### Agent modes

Restart the API after changing modes. The [provider configuration](genie_agent/provider.py) selects how Genie interprets a request. The commerce API validates every cart and order change.

| `AGENT_MODE` | Behavior | Configuration |
| --- | --- | --- |
| `ollama` | Runs the model locally without cloud fallback | `OLLAMA_MODEL` |
| `local` | Uses deterministic rules and a limited vocabulary | No model or API key |
| `auto` | Uses OpenAI when a key is present and local rules otherwise | `OPENAI_API_KEY`, optional `OPENAI_MODEL` |
| `llm` | Uses an OpenAI-compatible provider with streamed function calls | `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` |

Cloud providers may receive recent chat history, profile constraints and cart IDs. In `auto` mode, exhausted OpenAI credits trigger a labeled local fallback. Evaluations stop on that fallback to avoid attributing local results to OpenAI.

## Try an order

Create a vegetarian profile in Bengaluru with a budget that covers two portions. Use **Explore → All dishes** to browse the catalogue or **Nearby kitchens** to see profile-compatible menus.

| Send this to Genie | Expected behavior |
| --- | --- |
| “Something nice” | Genie asks one clarifying question. |
| “Order a dosa” | Genie searches menus, adds an eligible dish and shows the total. |
| “Make it two” | Genie updates the quantity and displays a new preview if the total fits the budget. |
| “Yes” | Genie submits the approved preview. Orders above ₹2,000 require a second approval. |

For a substitution, start with a paneer dish and say “Swap the paneer for something less spicy.” Genie looks for a milder choice at the same kitchen and keeps the quantity. If no replacement meets the constraints, the cart items stay unchanged.

### Checkout and delivery

- **Consent.** A confirmation ID expires after five minutes. It belongs to one user, cart version and quote. The server consumes it atomically. Editing the cart invalidates the previous preview.
- **High-value orders.** Above ₹2,000, the first approval returns `second_preview`. Show the updated quote and obtain a second explicit approval before submitting the new ID. External MCP clients are responsible for collecting human consent.
- **Prices.** Source prices, budgets and search limits use whole rupees. The API stores totals and dish prices in integer paise. For example, ₹343 equals 34,300 paise.
- **ETA.** Genie adds the longest preparation time to straight-line travel at 25 km/h. Missing delivery coordinates default to the city centre.

The simulator uses persisted order timestamps. Its accelerated timeline is independent of the displayed ETA.

| Elapsed time | Status |
| --- | --- |
| 0 seconds | `PLACED` |
| 10 seconds | `ACCEPTED` |
| 25 seconds | `PREPARING` |
| 60 seconds | `OUT_FOR_DELIVERY` |
| 120 seconds | `DELIVERED` |

## API and MCP

### Create an isolated test account

Each call to `POST /api/eval/token` creates a fresh account. The following Bash example requires curl and Python. It saves the token in the current shell and uses it to request the menu for restaurant `R001`.

```bash
export TWIGGY_TOKEN=$(curl -fsS http://127.0.0.1:8000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":[],"city":"Bengaluru","budget":500}' \
  | python -c 'import json,sys; print(json.load(sys.stdin)["token"])')

curl -fsS http://127.0.0.1:8000/api/get_menu \
  -H "Authorization: Bearer $TWIGGY_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"restaurant_id":"R001"}'
```

Supported diet values are `veg`, `jain`, `eggetarian` and `nonveg`.

### Connect an MCP client

In MCP Inspector, choose **Streamable HTTP**, use the exact `/mcp` URL below and provide the bearer token in the `Authorization` header. For clients that support environment interpolation, use this configuration.

```json
{
  "mcpServers": {
    "twiggy": {
      "type": "http",
      "url": "http://127.0.0.1:8000/mcp",
      "headers": {
        "Authorization": "Bearer ${env:TWIGGY_TOKEN}"
      }
    }
  }
}
```

### Tool reference

Each tool also accepts JSON at `POST /api/<tool-name>`. Use the current cart version from `view_cart` when swapping items. Replace sample IDs with values returned by the server.

| Tool | Example input |
| --- | --- |
| `search_restaurants` | `{"cuisine":"South Indian","veg":true,"max_price":500,"min_rating":4,"max_eta":60}` |
| `get_menu` | `{"restaurant_id":"R001"}` |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1,"budget_inr":500}` |
| `edit_cart` | `{"dish_id":"D0001","quantity":1}` |
| `swap_cart_item` | `{"dish_id":"D0001","replacement_id":"D0003","version":1,"less_spicy":true}` |
| `remove_from_cart` | `{"dish_id":"D0001"}` |
| `view_cart`, `clear_cart`, `preview_order`, `history` | `{}` |
| `place_order` | `{"confirmation_id":"<approved-preview-id>"}` |
| `track_order`, `cancel_order` | `{"order_id":"<order-id>"}` |

If a placement request times out, check `history` before retrying.

## Evaluation results

Each run used all 40 [sample intents](datasets/intents.json). The runner creates a separate account per intent, inspects tool traces and checks the resulting MongoDB cart and order state. Appropriate refusals and clarifying questions count as successful tasks.

| Metric | [Ollama · 25 Dec 2026](evaluations/ollama-run.json) | [Local rules · 24 Dec 2026](evaluations/local-run.json) |
| --- | ---: | ---: |
| Successful tasks | 32/40 (80%) | 34/40 (85%) |
| Detected constraint violations | 0 | 0 |
| Mean MCP calls per task | 2.40 | 2.55 |
| Mean chat latency | 1,913.83 ms | 179.15 ms |
| Median chat latency | 1,781.80 ms | 161.20 ms |
| Provider fees | $0.00 | $0.00 |

The Ollama run used Qwen3 1.7B on a Windows CPU with Ollama 0.40.26. All 40 tasks returned model token counts. Other tests shared the machine during that run. Latency includes chat turns and MCP calls, excluding account creation and evaluator database reads. Fees exclude hardware and electricity.

### What failed

| Intent IDs | Outcome |
| --- | --- |
| 5 | Ten paneer biryanis exceeded the ₹400 budget. A separate ₹2,058 checkout test verified double approval. |
| 6 | The requested restaurant, Spice House 7, was absent from the catalogue. |
| 15, 29 | No matching chicken biryani was available in Delhi or Pune. |
| 20, 34 | No eligible vegetarian dessert under ₹150 was available in Mumbai or Hyderabad. |
| 13, 27 | Ollama recommended a dessert but did not produce the expected checkout preview. |

An earlier Ollama test added an unrequested ₹100 limit to “order dosa.” The backend now ignores model-generated budgets in Ollama mode and uses explicit customer limits, the saved profile and the cart cap. A regression test covers this case.

## AI usage log

| Use | AI contribution | Verification and limits |
| --- | --- | --- |
| Development | OpenAI Codex assisted with the React interface, Python API, MCP integration, guardrails, tests, CI and documentation. | The repository contains [Python tests](tests/), [browser tests](frontend/tests/) and saved evaluation records. |
| Local inference | Qwen3 1.7B through Ollama converts natural-language requests into structured intents. The server applies price, eligibility and approval checks. | The [Ollama run](evaluations/ollama-run.json) recorded 9,912 input tokens and 787 output tokens. Both dessert recommendation failures are listed above. |
| Baseline | A deterministic parser runs without a language model. | The [rules run](evaluations/local-run.json) uses the same commerce tools and separate test accounts. |
| Cloud integration | The OpenAI-compatible adapter supports streamed tool arguments. | A live OpenAI attempt was blocked by exhausted credits. No cloud model score is reported. |

## Testing

Use a disposable MongoDB database whose name ends in `_test`. Seed it and start the API with the same configuration as the test process. The live tests create accounts and orders. Start Vite before running Playwright.

```bash
python -m pytest -q tests/test_rules.py tests/test_provider.py
LIVE=1 python -m pytest -q
python -m evaluations.run
npm --prefix frontend run build
cd frontend
npx playwright install chromium
npx playwright test
```

In PowerShell, set `$env:LIVE="1"` before running `python -m pytest -q`. The Windows browser test uses installed Edge. CI uses Chromium. For deterministic regression tests, set `AGENT_MODE=local` on the server.

The [evaluation runner](evaluations/run.py) writes `evaluations/results.json` and `evaluations/results-summary.json`. For paid providers, set `INPUT_USD_PER_M` and `OUTPUT_USD_PER_M` to estimate costs from reported usage. Missing usage or rates leave the estimate unknown.

### MCP Inspector smoke test

From the repository root, run the official Inspector CLI against a local disposable server.

```sh
npm install --prefix .local --save-exact @modelcontextprotocol/inspector@2.13.0 --no-audit
node scripts/inspector.mjs
```

The recorded checks passed 25 Python tests and a desktop/mobile Playwright flow and a separate two-session demo check. Inspector verified 13 typed tool schemas and executed all eight mandatory tools, including simulated placement and cancellation.

## Architecture

| Component | Responsibility |
| --- | --- |
| [Frontend](frontend/src/) | React, TypeScript and Vite UI with server-sent events for chat and tracking |
| [Commerce API](backend/) | FastAPI, asynchronous PyMongo, Argon2id passwords, JWT authentication and order validation |
| [MCP server](mcp_server/) | Authenticated Streamable HTTP endpoint using the official Python SDK |
| [Genie agent](genie_agent/) | Intent parsing, MCP tool calls, conversation history and confirmation handling |
| [Datasets](datasets/README.md) | Original restaurant, dish and evaluation data |

See [Architecture and checkout protocol](ARCHITECTURE.md) for the data model, trust boundaries, delivery assumptions and concurrency controls.

## Submission checks

### Credentials and Git history

The tracked [.env.example](.env.example) contains configuration names and blank secret fields. Keep the real `.env` local. From the root, run the following before pushing.

```sh
git check-ignore .env
python -m scripts.check_secrets
```

The [scanner](scripts/check_secrets.py) checks tracked and non-ignored files plus objects reachable through local Git refs. It looks for common token patterns and exact matches to selected local credentials. The [CI workflow](.github/workflows/ci.yml) checks out full history for this step. A clean result cannot rule out every kind of secret. If a real secret is discovered, revoke it and coordinate any history cleanup before publishing.

### Private-window check

Open the application in a new private window and choose **Try demo**. Add D0001 in Explore. Open a second independent browser context, choose **Try demo** again and confirm the cart is empty. The automated check creates two isolated contexts. Run it from the repository root against the local app.

```sh
cd frontend
npx playwright test tests/demo.spec.ts
```

For a deployed instance, set `DEMO_URL` to its public HTTPS address before running the same test. Verify the link from a second device without a developer session. The test creates two demo accounts and adds one cart item without placing an order.

## Vercel deployment

Use Vercel for the web app, Render for FastAPI and MCP, and MongoDB Atlas for storage. This setup connects the browser directly to the hosted API. Publish the changes to your GitHub branch before importing it into either service.

### 1. Prepare the database

Create a [MongoDB Atlas](https://www.mongodb.com/atlas) cluster and a database user with read/write access to a dedicated database named `twiggy`. Copy the driver connection string, replace the password placeholder with the URL-encoded password and store it only on the backend. Allow the backend service's outbound IP ranges in Atlas Network Access. If the first deploy starts before the IPs are allowed, retry after adding them.

### 2. Create the backend

In [Render](https://dashboard.render.com/), create a **Web Service** from the GitHub repository. Leave the root directory blank and choose Python 3. Use these settings for a single demo instance.

| Setting | Value |
| --- | --- |
| Build command | `pip install -r requirements.txt` |
| Start command | `python -m scripts.seed && python -m uvicorn backend.main:app --host 0.0.0.0 --port $PORT` |
| Health check | `/healthz` |

Set these environment variables in Render. Replace the examples with your own values.

| Variable | Value |
| --- | --- |
| `PYTHON_VERSION` | `3.12.13` |
| `PORT` | `10000` |
| `MONGO_URI` | Atlas driver connection string |
| `DB_NAME` | `twiggy` |
| `JWT_SECRET` | A new secret generated as described in [environment setup](#configure-the-environment) |
| `AGENT_MODE` | `local` for rules without inference fees |
| `MCP_URL` | `http://127.0.0.1:10000/mcp` |
| `ALLOWED_HOSTS` | `127.0.0.1:*,localhost:*,your-api.onrender.com` |
| `FRONTEND_ORIGINS` | Set this after step 3 to your exact production URL, such as `https://your-app.vercel.app` |

Replace the Render hostname in `ALLOWED_HOSTS` with your assigned hostname. Check `https://your-api.onrender.com/healthz` for a successful database ping. The seed runs on each restart with this demo command. Use a separate seed job for production.

### 3. Import the frontend

Open [Vercel New Project](https://vercel.com/new) and import the same repository. Set **Root Directory** to `frontend`. The [Vercel configuration](frontend/vercel.json) selects Vite, `npm ci`, `npm run build` and `dist`. Choose Node.js 24.

Add **only** `VITE_API_ORIGIN=https://your-api.onrender.com` in Vercel. Use the actual backend origin without `/api`. Vite exposes this value to browsers. Keep all keys, tokens and MongoDB credentials on the backend. Deploy again if you change the frontend variable.

### 4. Connect and verify

Copy the stable Vercel production URL into `FRONTEND_ORIGINS` on Render and let it restart. Use comma-separated exact origins for additional domains. The demo button needs `POST /api/eval/token` enabled. Rate-limit it before sharing the site. Test the production URL in a private window using [these checks](#private-window-check). For external MCP clients use the Render URL with `/mcp`.

**AI hosting:** A hosted API cannot reach Ollama on your laptop via loopback. The rules setting above enables ordering without a model. For Qwen3, use a backend host with enough memory to run Ollama alongside FastAPI, bind Ollama to loopback and use `AGENT_MODE=ollama`. Alternatively use a hosted model with `AGENT_MODE=llm` and backend-only credentials.

## Deployment notes

Build the API image from the repository root and the web image from `frontend/`. For MongoDB Atlas, supply `MONGO_URI`, `DB_NAME` and `JWT_SECRET` through a secret manager. Run the seed as a one-off job before starting the API. The supplied Compose file overrides the database URI for local use.

Route `/api/` and `/mcp` to the API. Preserve the `Authorization` and `Host` headers, disable proxy buffering for streams and configure `ALLOWED_HOSTS` for the public hostname and internal MCP client. Use HTTPS, restrict database access, rate-limit authentication and chat, and restrict test token issuance to evaluation windows.

Docker and hosted deployment were not verified in the recorded local runs.
