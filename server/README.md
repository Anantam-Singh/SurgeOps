# SurgeOps Server

Node.js + Express 5 + Mongoose backend for SurgeOps.

```bash
cp .env.example .env    # fill in MONGO_URI
npm install
npm run seed:reset      # demo data
npm run demo:data       # before a demo: 6 stores, 3 weeks of real sales, live surges; replaces the demo stores' orders
npm run dev             # http://localhost:5000
```

Source lives in `src/` — feature modules in `src/modules/`, the detection/ML/recommendation
engine in `src/engine/`, AI reasoning providers in `src/ai/`.

See the [project README](../README.md) for full architecture, environment variables, and API docs.

## Model evaluation

`eval/` scores the surge detector and the ML demand-forecast model, the way RAGAS scores a RAG pipeline:

```bash
npm run eval        # synthetic benchmark with known surges (offline, ~1 min)
npm run eval:db     # forecast backtest on your MongoDB orders (read-only)
npm run eval:all    # both
```

It writes `eval/reports/eval-report.md` (scorecard and tables) and `eval-report.json` (every number).

- **Surge detector:** the trained model, with the old rule beside it: accuracy, precision, recall, F1, ROC-AUC and PR-AUC against labelled surges. Also how many surge events are caught, how quickly, and the false-alarm rate, plus sweeps of the percentage threshold and of the significance check (`minZScore`).
- **Forecast model:** MAE, RMSE, WAPE, R² and the hit rate. These come from training-and-forecast rounds that move forward through time, scored against three naive forecasts and an oracle that shows the best score achievable.

The evaluation runs the production code itself (`readNetwork()` and `detectWithModel()`, the old rule's `detectSurge()`, and the model's own row builder, training window and model settings). Use `--seed=N` for a different benchmark, `--days=N` for a longer history, and `--weekend-spread=0.15` to give each store its own weekend lift (by default every store sells 1.25x on weekends).

**Daily forecast:** `src/engine/dailyForecast.js` forecasts whole days from a store's recent level and how that weekday usually sells, corrected by a small model taught on other shops. Made the night before, it is 85.1% accurate per store and category on US autumn sales it never saw (84.4% without the model). Check with `node eval/research/r7/daily.js <spring.csv.gz> <summer.csv.gz> <autumn.csv.gz>`. Before festivals, holidays and cricket matches (`data/occasions.json`, add your own) it is raised by an estimate from US shops; `OCCASION_EFFECTS=off` turns that off.

**Shared models:** `src/engine/ml/shared-models.json` was taught on [FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) (Dingdong-Inc, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) and US supermarket baskets. Keep this credit if you share the file.

**Model research:** `eval/research/` holds the experiments that chose the forecast model: 18 model families, learning curves, over/under-fitting curves, training-data and confidence tests (round 1, v5), then an error breakdown by kind of hour and the input fixes it led to (round 2, v6), then the weekend factors (round 3, v7), then a fair accuracy ceiling, other model families and boosters that learn multiples of normal (round 4, v8), then a calm-hour blend each training run chooses on its latest 48 hours (round 5, v9), then surges taken out of the shared hourly pattern with a test that allows for lumpy multi-unit orders, and the hour three back as an input (round 6, v10). It's Python + scikit-learn, run on the production rows, with each choice from round 2 on also checked on a read-only snapshot of your orders (from round 6 also with the demo stores' hours lined up on the demo generator's, where the snapshot's hour offset doesn't blur them). Every decision is written up in `docs/ML_Model_Decision_Log.pdf`. Rounds 7 to 9 (v11, v12) compared 28 models on real supermarket sales and 14 on quick-delivery stores, tested weather, holidays and discounts as inputs, and are written up in `eval/research/README.md`.
