# SurgeOps — Surge Demand Detection & Inventory Rebalancing Platform

SurgeOps monitors live order flow across a network of quick-commerce fulfillment centers ("dark stores"),
detects localized demand surges in real time, and recommends inventory transfers between stores — each
recommendation driven by a trained ML demand forecast and explained in plain language by an AI reasoning layer.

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
└── docs/            project guide + report PDFs
```

| Layer | Where | What it does |
|---|---|---|
| Auth | `server/src/modules/auth`, `users` | Google/GitHub OAuth + email and password sign-in; JWT sessions; every account's data is fully isolated |
| Areas | `server/src/modules/areas` | Per-account fulfillment centers with geo, capacity, per-category stock |
| Orders | `server/src/modules/orders` | Immutable order event stream; server-side pricing from the shared catalog |
| Surge detection | `server/src/engine/detectors`, `engine/velocity.js` | Rule-based: current-window demand vs. 5-day same-hour median per area × category, adjusted for each store's weekend-vs-weekday pattern; alerts when it is ≥ the threshold (default +50%) **and** statistically significant (z ≥ 2.5 for the last hour, or for the last two hours together), so random variation at quiet stores doesn't alert |
| ML forecasting | `server/src/engine/ml` | Gradient boosting + Poisson GLM ensemble (pure JS, no ML dependencies) trained on 14 days of order history; predicts next-hour demand with a calibrated confidence + feature importance. Each store's normal demand, its weekend lift and the hourly pattern all stores share are estimated with surge hours and festivals taken out, the boosters learn each hour as a multiple of that normal level (so small and big stores share what they learn) and see how each of the last three hours ran against it, each training run picks the calm-hour blend that best forecast its latest 48 hours, and a surge-tuned booster takes over while a surge runs. Why this model: `docs/ML_Model_Decision_Log.pdf` |
| Recommendations | `server/src/modules/recommendations`, `engine/recommender` | Best-source transfer matching (surplus, distance, perishability) sized by the ML forecast; accepting one moves real stock |
| AI reasoning | `server/src/ai` | Gemini / OpenAI / deterministic offline provider — every recommendation always gets a grounded explanation |
| Enrichment | `server/src/engine/enrichers` | Weather + festival demand multipliers, cron-scheduled recalibration |
| Analytics | `server/src/modules/analytics` | Live area-demand and velocity-curve aggregates for the dashboard |

### The pipeline

1. An order is posted (`POST /api/orders`) → priced server-side, persisted.
2. An `order.created` hook runs surge detection for that order's categories.
3. If demand crosses the configured threshold vs. baseline and is significantly above normal (`defaults.minZScore` in the config, default 2.5; a rise sustained over two windows also counts), a `SurgeAlert` opens (and stale alerts auto-resolve when demand subsides).
4. A `surge.detected` hook auto-generates a recommendation: snapshot deficit vs. ML-predicted next-window demand → best transfer source → AI rationale.
5. Accepting a recommendation (`PATCH /api/recommendations/:id/status`) atomically shifts capacity **and** category stock between the two stores.

## Setup

Requirements: Node.js ≥ 18, a MongoDB connection string (Atlas free tier works).

```bash
# 1. Backend
cd server
cp .env.example .env        # then fill in MONGO_URI (and optionally OAuth keys — see below)
npm install
npm run seed:reset          # demo data: 3 areas, 6 products, 5 days of order history
npm run demo:data           # optional, before a demo: 6 stores, 15 days of history and live surges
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
GET   /api/analytics/area-demand    live per-area×category demand vs baseline
GET   /api/analytics/velocity-curve?areaId=   hourly demand time series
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
- **Time windows differ by purpose, by design:** surge detection compares against a ~5-day baseline (`surge.service.js` `BASELINE_LOOKBACK_DAYS`), its weekend adjustment reads the last 14 days (`velocity.js` `WEEKEND_PROFILE_DAYS`) and ML training looks back ~14 days, recent days weighted more (`demandForecastModel.js` `TRAIN_LOOKBACK_DAYS`). Data older than all three windows is inert until refreshed.

## License

[MIT](LICENSE)
