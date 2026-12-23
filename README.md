# SurgeOps — Surge Demand Detection & Inventory Rebalancing Platform

SurgeOps monitors live order flow across a network of quick-commerce fulfillment centers ("dark stores"),
detects localized demand surges in real time, and recommends inventory transfers between stores — each
recommendation driven by a trained ML demand forecast and explained in plain language by an AI reasoning layer.

It works with two companion apps, each with its own website and server:

| App | Website | Server | What it does |
|---|---|---|---|
| **SurgeOps** (`server/`, `client/`) | http://localhost:3000 | :5000 | finds surges, forecasts demand, suggests transfers |
| **Stockroom** ([`inventory/`](inventory/README.md)) | http://localhost:3100 | :5100 | owns products, stock and orders |
| **Jhatpat** ([`shop/`](shop/README.md)) | http://localhost:3200 | :5200 | the shop people order from |

```
 shopper ──order──▶ Jhatpat ──order──▶ Stockroom ──orders, stock──▶ SurgeOps
                       ▲                   ▲                           │
                       │                   └──── approved transfers ───┤
                       └──────────── surges: limits and prices ────────┘
```

Each app keeps working when another is down. SurgeOps also still works alone.

📘 **New to the codebase?** Read [`docs/SurgeOps_Complete_Guide.pdf`](docs/SurgeOps_Complete_Guide.pdf) —
a beginner-friendly walkthrough of every component, with interview-style Q&A for every concept used.

## Repository layout

```
├── server/          Node.js + Express 5 + Mongoose (MongoDB) backend
│   └── src/
│       ├── modules/     feature modules (auth, areas, orders, surges, recommendations, analytics, ml, ...)
│       ├── engine/      surge detector, ML forecaster, transfer recommender, enrichers
│       ├── ai/          reasoning providers (Gemini / OpenAI / offline)
│       ├── middleware/  auth guard, error handler, request logger, hooks registry
│       └── scripts/     seed, baseline backfill
├── client/          React 19 + Vite + Tailwind CSS 4 frontend
├── inventory/       Stockroom: server/ and client/
├── shop/            Jhatpat: server/ and client/
├── scripts/         setup and dev for all three apps
└── docs/            project guide + report PDFs
```

| Layer | Where | What it does |
|---|---|---|
| Auth | `server/src/modules/auth`, `users` | Google/GitHub OAuth + email and password sign-in; JWT sessions; every account's data is fully isolated |
| Areas | `server/src/modules/areas` | Per-account fulfillment centers with geo, capacity, per-category stock |
| Orders | `server/src/modules/orders` | Immutable order event stream; server-side pricing from the shared catalog |
| Surge detection | `server/src/engine/ml/surgeModel.js`, `engine/detectors` | A trained model (250 small decision trees, taught on Chinese quick-delivery stores, a US supermarket chain and generated stores) reads 25 facts about each store and category every hour: sales against normal over the last 1, 2 and 3 hours, how uneven sales usually are, whether the rest of the store or the other stores are busy too, festival and weather. It gives the chance that this is a real surge; the alert opens at 25%, or 10% when at least 4 extra units are going. Alerts under 50% stay a warning, which moves stock but never changes a price. The old fixed rule (`ruleBasedDetector.js`) still covers stores with less than five days of sales |
| ML forecasting | `server/src/engine/ml` | Two gradient boosting models, averaged (pure JS, no ML dependencies), trained on 14 days of order history: one forecasts the median, which is best in ordinary hours, the other the mean, which is best in busy ones. They predict next-hour demand with a calibrated confidence and feature importance. Each store's normal demand, its weekend lift and the hourly pattern all stores share are estimated with surge hours and festivals taken out. The boosters learn each hour as a multiple of that normal level, so small and big stores share what they learn, and see how the last three hours and this weekday compare with normal. Each forecast is averaged with the same pair taught on other shops (216 quick-delivery stores and US supermarkets, `shared-models.json`). Chosen by testing on real sales: [`server/eval/research`](server/eval/research/README.md). Earlier decisions: `docs/ML_Model_Decision_Log.pdf` |
| Recommendations | `server/src/modules/recommendations`, `engine/recommender` | Works out which shelves will run empty in the next 24 hours, surge or not, and which store can best spare the stock: sales saved at the short store, less sales the sender may lose, plus fresh food kept from going to waste, less the trip. Accepting one moves real stock |
| AI reasoning | `server/src/ai` | Gemini / OpenAI / deterministic offline provider — every recommendation always gets a grounded explanation |
| Enrichment | `server/src/engine/enrichers` | Weather + festival demand multipliers, cron-scheduled recalibration |
| Analytics | `server/src/modules/analytics` | Live area-demand and velocity-curve aggregates for the dashboard |

### The pipeline

1. An order is posted (`POST /api/orders`) → priced server-side, persisted.
2. An `order.created` hook runs surge detection for that order's categories.
3. The surge model reads every store's last hours. If it is sure enough that this is a surge and not a busy hour, a `SurgeAlert` opens (and stale alerts auto-resolve when demand subsides). A sweep every minute does the same without a new order.
4. From the same reading the planner forecasts each shelf's next 24 hours. For a shelf that will run short it keeps one open suggestion, with the best sending store, the amount and the reason, and refreshes it as sales and stock change. If no store can spare any, it says to order from the supplier.
5. Accepting a recommendation (`PATCH /api/recommendations/:id/status`) atomically shifts capacity **and** category stock between the two stores.

## Run all three apps

Requirements: Node.js 22 or newer, and MongoDB running on this computer (or put a connection string in `server/.env` and
`inventory/server/.env` with a different database name in each).

```bash
npm run setup     # installs everything, writes the .env files, loads demo data
npm run dev       # starts all six programs; Ctrl+C stops them
npm run rush      # optional: a burst of real orders through the shop, to set off a surge
npm test          # every server's tests
```

| Sign in to | with |
|---|---|
| SurgeOps | demo@surgeops.local / surgeops-demo |
| Stockroom | manager@stockroom.local / stockroom-demo |
| Jhatpat | no sign-in |

On your computer, UPI, card, netbanking and wallet are practice payments that take no money. Real ones need your own Razorpay keys: see [shop/README.md](shop/README.md#taking-online-payments).

The demo's sales history comes from real supermarket baskets: see
[server/data/grocery-history](server/data/grocery-history/README.md).

## Run SurgeOps alone

Requirements: Node.js ≥ 18, a MongoDB connection string (Atlas free tier works).

```bash
# 1. Backend
cd server
cp .env.example .env        # then fill in MONGO_URI (and optionally OAuth keys — see below)
npm install
npm run seed:reset          # demo data: 3 areas, 6 products, 5 days of order history
npm run demo:data           # optional, before a demo: 6 stores, 3 weeks of real sales and live surges.
                            # Replaces the orders and alerts of the demo account's stores
npm run dev                 # http://localhost:5000

# 2. Frontend (separate terminal)
cd client
npm install
npm run dev                 # http://localhost:3000
```

Sign in with **demo@surgeops.local** / **surgeops-demo** to see the seeded demo
network, or register any other email (or use Google / GitHub) to start a fresh,
empty account.

The server validates required configuration at startup and exits with an
actionable message if `MONGO_URI` or `JWT_SECRET` is missing, rather than
failing cryptically on the first query or login.

### Tests

The backend's pure business logic (surge velocity, transfer recommender,
threshold resolution, offline AI reasoning, ML feature vectors) is covered by a
unit-test suite using Node's built-in test runner — no extra dependencies:

```bash
cd server
npm test
```

### New accounts and surge detection

Surge detection compares current demand against several days of history. A brand-new account has none,
so detection stays silent no matter how many orders you inject. Backfill a realistic baseline first:

```bash
cd server
npm run backfill-baseline -- --email=you@example.com
```

### Environment variables (`server/.env`)

| Variable | Required | Purpose |
|---|---|---|
| `MONGO_URI` | yes | MongoDB connection string |
| `JWT_SECRET` | yes | Signs session tokens (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
| `AI_PROVIDER` | no | `offline` (default, no key needed), `gemini`, or `openai` — falls back to offline automatically on failure |
| `GEMINI_KEY` / `OPENAI_KEY` | no | Only if using a real LLM provider |
| `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET` | no | Enable OAuth sign-in buttons |
| `CLIENT_URL`, `SERVER_BASE_URL` | no | Frontend origin / backend public URL (default localhost:3000 / :5000) |
| `OPENWEATHER_API_KEY` | no | Live weather enrichment |
| `RECALIBRATION_CRON` | no | Cron cadence for enrichment + ML retraining (default every 30 min) |

Frontend: `client/.env` → `VITE_API_BASE_URL=http://localhost:5000`.

## API surface

All routes except `/api/auth/*`, `/api/health`, and product reads require `Authorization: Bearer <jwt>`.

```
POST  /api/auth/register            create account / set password { email, password }
POST  /api/auth/login               email + password login { email, password }
GET   /api/auth/google|github       OAuth flows (redirect back with ?token=)
GET   /api/auth/me                  current identity

GET/POST/PATCH /api/areas           your fulfillment centers
PATCH /api/areas/:id/stock          manually adjust one category's stock { category, deltaUnits }
GET/POST       /api/orders          order feed / ingestion (triggers detection)
POST  /api/orders/simulate         simulate a store trading { areaId, category?, orders, durationMinutes, includeBaseline? }
GET   /api/surges?status=open       surge alerts   POST /api/surges/detect  manual sweep
GET   /api/recommendations          transfer recommendations
PATCH /api/recommendations/:id/status   accepted | rejected | executed
GET   /api/analytics/area-demand    live per-area×category demand vs its normal level
GET   /api/analytics/velocity-curve?areaId=   hourly demand time series
GET   /api/analytics/daily-forecast           today's and tomorrow's expected units per area×category, against stock
GET   /api/ml/status                model state   POST /api/ml/train  manual retrain
```

## Known limitations

- Email sign-in uses a real password, hashed with scrypt (random per-password salt, parameters stored alongside the hash — see `modules/auth/password.js`). Ownership of the address is still not email-verified, so whoever registers an address first claims it; use OAuth for a provider-verified identity.
- Accounts are unified by email — signing in to the same address via email or Google/GitHub resolves to one account, so data never fragments across login methods. An account created via OAuth can add a password through **Register**.
- Existing accounts without a password (created before passwords, or via OAuth) can have one set from the CLI:
  ```bash
  cd server
  npm run set-password -- --email=you@example.com --password='your password'
  ```
- The ML model trains globally across accounts (patterns only — no account's raw numbers are exposed to another).
- The product catalog is shared across accounts (reads public, mutations require auth).
- ML training runs in a worker thread (`engine/ml/trainingWorker.js`), off the main event loop, so a retrain (a few seconds) never blocks incoming requests. It uses every training row up to a 20,000-row safety cap.
- **Time windows differ by purpose, by design:** the surge model reads up to 14 days of hourly sales (`surgeInputs.js` `HISTORY_HOURS`), the rule for new stores the last 5 (`surge.service.js` `BASELINE_LOOKBACK_DAYS`), the weekend adjustment the last 14 days (`velocity.js` `WEEKEND_PROFILE_DAYS`) and ML training looks back ~14 days, recent days weighted more (`demandForecastModel.js` `TRAIN_LOOKBACK_DAYS`). Data older than all three windows is inert until refreshed.

## License

[MIT](LICENSE)

## Publishing

[docs/PUBLISHING.md](docs/PUBLISHING.md) has the steps for putting all three apps and their database online.
