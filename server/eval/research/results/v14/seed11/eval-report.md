# SurgeOps model evaluation

Generated 2026-12-23T09:10:36.309Z · model `gbm_pair_v12` · benchmark seed 11 · 14 days × 8 stores × 3 categories

## Scorecard (synthetic benchmark with known surges)

| Component | Metric | Score | Verdict |
| --- | --- | --- | --- |
| Surge detector | Accuracy | 93.4% | fair |
| Surge detector | Precision (alerts that were real surges) | 77.7% | fair |
| Surge detector | Recall (surge hours caught) | 79.2% | fair |
| Surge detector | F1 | 78.4% | fair |
| Surge detector | ROC-AUC | 0.979 | good |
| Surge detector | Surge events caught (any hour) | 84.9% | fair |
| Demand forecast (ML) | Forecast accuracy (1 − WAPE) | 74.4% | fair |
| Demand forecast (ML) | Hit rate (within ±20% or ±2 units) | 69.4% | fair |
| Demand forecast (ML) | R² | 0.819 | good |
| Demand forecast (ML) | Skill vs best naive (median5d) | +26.0% | good |
| Demand forecast (ML) | Surge early-warning F1 (next hour) | 53.2% | fair |

Verdicts are rough rules of thumb for hourly retail demand, not formal standards.

## How this was measured

- **Benchmark data:** seeded synthetic order history with Poisson noise, a daily demand curve, weekend uplift, stores from 0.5× to 8× volume, a 36-hour festival, sunny-weather beverage lifts, and injected events of **known** size. About 65% of events are real surges (+50% to +300%) and 35% are near-miss bumps (+15% to +45%) that must not be flagged.
- **Ground truth:** an hour counts as a surge when true demand is ≥ 1.5× that store's normal for that hour (the spec's "more than 50%" rule).
- **What's tested:** the production code itself: `readNetwork()` and `detectWithModel()` for the alerts, `detectSurge()` for the old rule, and the forecast model's own row builder, training window and model settings from `engine/ml/demandForecastModel.js`.
- **No leakage:** the forecaster is always scored on hours after its training cutoff.

## Surge alerts (trained model `surge_gbm_v1`)

Boosted trees give the chance that a store is surging in a category, from its last hours, what is normal for it, its other categories and the other stores. An alert needs a chance of 25%, or 10% when at least 4 units an hour more than normal are at stake. High and critical alerts, which change prices in the shop, need 50%. The model was taught on other shops (`eval/research/r11`), never on this benchmark's worlds.

Scored 5,184 store × category × hour windows; it had enough history for 100.0% of them.

| Metric | Trained model | Old rule |
| --- | --- | --- |
| Precision (alerts that were real surges) | 77.7% | 73.6% |
| Recall (surge hours caught) | 79.2% | 59.1% |
| F1 | 78.4% | 65.5% |
| Accuracy | 93.4% | 90.6% |
| Surge hours caught / missed / false alarms | 623 / 164 / 179 | 465 / 322 / 167 |
| ROC-AUC | 0.979 | 0.832 |
| PR-AUC (avg precision) | 0.942 | 0.610 |
| Precision outside festivals | 46.4% | 48.9% |
| Recall outside festivals | 73.5% | 75.8% |
| Surges caught in any hour | 84.9% | 86.0% |
| Surges caught in the first hour | 73.1% | 73.1% |
| False alarms per store per day | 1.46 | 1.76 |
| Near misses (+15–45%) wrongly flagged | 12.3% | 13.2% |
| Recall for rises of +50–100% | 68.6% | 32.0% |
| Recall for rises of +100–200% | 84.3% | 74.5% |
| Recall for rises of +200%+ | 96.0% | 93.9% |

High and critical alerts alone: precision 96.3%, recall 53.4%.

Most surge hours here are festival hours, and the festival calendar is one of the model's inputs. The rows outside festivals show what it does without that help.


## The old rule, in detail (surge ≥ +50% and z ≥ 2.5)

Still used for stores with less than five days of sales.

An alert needs demand to be at least +50% above normal **and** at least 2.5 standard deviations above it, so ordinary random variation doesn't count. "Normal" is the 5-day same-hour median, adjusted for the store's weekend-vs-weekday pattern. A rise that isn't significant in one hour can be confirmed by the last two hours together. As in production, festival and weather multipliers lower the threshold while they apply.

Scored 5,184 store × category × hour windows. The detector could give a verdict for 100.0% of them (the rest had no baseline history, which counts as "no alert").

|  | Actually surge | Actually normal |
| --- | --- | --- |
| **Alert raised** | 465 (true positive) | 167 (false alarm) |
| **No alert** | 322 (missed) | 4230 (true negative) |

| Metric | Value | Meaning |
| --- | --- | --- |
| Accuracy | 90.6% | share of all windows judged correctly (inflated by the many normal hours) |
| Precision | 73.6% | when it alerts, how often it is a real surge |
| Recall | 59.1% | share of real surge hours it alerts on |
| F1 | 65.5% | balance of precision and recall |
| Specificity | 96.2% | normal hours correctly left alone |
| Balanced accuracy | 77.6% | mean of recall and specificity |
| MCC | 0.606 | −1…1, robust to class imbalance |
| ROC-AUC (surge %) | 0.832 | how well surge % alone ranks surge hours above normal ones |
| ROC-AUC (significance score) | 0.847 | same, using the z-score |
| PR-AUC (avg precision) | 0.610 | threshold-free precision/recall quality |

### Events

| Metric | Value |
| --- | --- |
| Injected surge events | 93 |
| Caught (alert in any hour of the event) | 86.0% |
| Caught in the first hour | 73.1% |
| Mean delay to first alert | 0.17 h |
| False-alarm episodes | 127 |
| False alarms per store per day | 1.76 |
| Near-miss bumps (+15–45%) wrongly flagged | 13.2% |

### Recall by surge size

| True increase | Surge hours | Recall |
| --- | --- | --- |
| +50–100% | 331 | 32.0% |
| +100–200% | 357 | 74.5% |
| +200%+ | 99 | 93.9% |

### By store volume (normal units per hour)

| Volume | Windows | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| < 2 units/h | 692 | 88.9% | 7.9% | 14.5% | 0.17% |
| 2–8 units/h | 2102 | 70.1% | 51.1% | 59.1% | 3.87% |
| 8–25 units/h | 1721 | 74.9% | 78.3% | 76.6% | 4.81% |
| 25+ units/h | 669 | 76.1% | 84.3% | 80.0% | 4.76% |

### Threshold sweep

Same detector, different surge-% thresholds. The current setting is +50%; best F1 here is at **+70%** (F1 65.8%).

| Threshold | Accuracy | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| +20% | 90.0% | 69.8% | 60.5% | 64.8% | 4.69% |
| +30% | 90.1% | 70.8% | 59.7% | 64.8% | 4.41% |
| +40% | 90.4% | 72.4% | 59.3% | 65.2% | 4.05% |
| +50% (current) | 90.6% | 73.6% | 59.1% | 65.5% | 3.80% |
| +60% | 90.7% | 74.9% | 58.3% | 65.6% | 3.50% |
| +70% | 90.9% | 76.6% | 57.7% | 65.8% | 3.16% |
| +80% | 91.0% | 78.0% | 56.8% | 65.7% | 2.87% |
| +90% | 91.0% | 79.1% | 55.3% | 65.1% | 2.62% |
| +100% | 90.9% | 79.8% | 53.4% | 64.0% | 2.41% |
| +110% | 90.9% | 81.9% | 51.7% | 63.4% | 2.05% |
| +120% | 90.7% | 82.2% | 49.8% | 62.0% | 1.93% |
| +130% | 90.7% | 82.9% | 48.7% | 61.3% | 1.80% |
| +140% | 90.7% | 84.0% | 47.5% | 60.7% | 1.61% |
| +150% | 90.4% | 84.0% | 45.5% | 59.0% | 1.55% |

### Significance check strictness

At the +50% threshold, requiring demand to be at least N standard deviations above normal. z ≥ 0 means the percentage alone decides.

| Min z-score | Accuracy | Precision | Recall | F1 | Surge events caught |
| --- | --- | --- | --- | --- | --- |
| 0 (percentage only) | 79.9% | 41.2% | 75.5% | 53.3% | 96.8% |
| 1 | 83.1% | 46.5% | 73.2% | 56.8% | 96.8% |
| 1.5 | 86.1% | 53.3% | 69.5% | 60.3% | 96.8% |
| 2 | 88.8% | 62.6% | 64.7% | 63.6% | 91.4% |
| 2.5 (current) | 90.6% | 73.6% | 59.1% | 65.5% | 86.0% |
| 3 | 91.1% | 81.2% | 53.6% | 64.6% | 83.9% |

## Demand forecast model — synthetic benchmark

Rolling-origin backtest: 4 retrain-and-forecast rounds, each trained like production (last 14 days, recency-weighted, two boosters, averaged) and then forecasting the next 24 h it never saw. 2,304 hourly predictions in total.

| Forecaster | MAE | RMSE | WAPE | Accuracy (1−WAPE) | Hit rate ±20%/±2 | R² | Bias |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ML model (two boosters, averaged)** | 3.44 | 7.12 | 25.6% | 74.4% | 69.4% | 0.819 | -0.42 |
| Naive: same as last hour | 5.13 | 9.87 | 38.2% | 61.8% | 53.7% | 0.652 | 0.02 |
| Naive: same hour yesterday | 6.93 | 15.14 | 51.6% | 48.4% | 49.3% | 0.181 | 1.40 |
| Naive: 5-day same-hour median | 4.65 | 9.33 | 34.6% | 65.4% | 57.9% | 0.689 | -1.16 |
| *Oracle: knows the true rate (best achievable)* | 2.54 | 3.68 | 18.9% | 81.1% | 75.0% | 0.952 | 0.13 |

Mean actual demand: 13.43 units/hour. Bias > 0 means over-forecasting.

Hourly order counts are noisy, so even a perfect model has MAE ≈ 2.54 (the oracle row). The model captures **+57.1%** of the possible improvement from the best naive forecast (4.65) down to that floor.

**Skill score** (1 − MAE_model / MAE_naive; > 0 means the model beats that naive forecast): vs last hour +32.8%, vs same hour yesterday +50.3%, vs 5-day median +26.0%.

### During surges vs normal hours

| Hours | n | Model MAE | Model bias | Model accuracy | Last-hour MAE |
| --- | --- | --- | --- | --- | --- |
| Surge hours | 350 | 7.22 | -4.57 | 68.6% | 9.26 |
| Normal hours | 1954 | 2.77 | 0.32 | 76.4% | 4.38 |

Negative bias during surges means the model under-forecasts exactly when the transfer quantity matters most.

### Surge early warning (what-if)

Flag "surge next hour" when the forecast is ≥ 1.5× the 5-day normal. Production does not do this: alerts come from the surge model, and early warnings from how long the stock will last (`engine/recommender/transferPlanner.js`).

| Flag source | Precision | Recall | F1 | Accuracy |
| --- | --- | --- | --- | --- |
| ML forecast | 50.9% | 55.7% | 53.2% | 85.1% |
| Last hour persists | 37.1% | 61.7% | 46.4% | 78.3% |

### By category

| Category | n | MAE | Accuracy (1−WAPE) | R² |
| --- | --- | --- | --- | --- |
| beverages | 768 | 4.64 | 73.0% | 0.762 |
| snacks | 768 | 3.01 | 77.9% | 0.914 |
| essentials | 768 | 2.68 | 71.9% | 0.759 |

### Is the model's confidence meaningful?

Confidence is the model's estimated chance that the actual lands within ±20% or ±2 units of the forecast (a "hit"). It is calibrated when that matches how often forecasts actually hit: mean confidence **70.4%** vs actual hit rate **69.4%**.

Spearman correlation between confidence and error: absolute error **-0.378**, relative error **0.175**. Negative means higher confidence goes with smaller errors. Relative error is the fairer test, because absolute error grows with store volume.

| Confidence tercile | Mean confidence | Actual hit rate | MAE | WAPE |
| --- | --- | --- | --- | --- |
| Low | 54% | 54% | 3.79 | 26.2% |
| Mid | 68% | 66% | 5.08 | 23.6% |
| High | 89% | 88% | 1.46 | 34.2% |

### What the model relies on (feature importance)

| Feature | Importance |
| --- | --- |
| profileDemand | 96.5% |
| recentVsProfile | 1.5% |
| thirdHourVsProfile | 0.5% |
| hourOfDay | 0.3% |
| recentVelocity | 0.3% |
| sameHourLastWeek | 0.3% |
| dayOfWeek | 0.2% |
| priorVelocity | 0.2% |
| priorVsProfile | 0.1% |
| weekdayVsUsual | 0.1% |
| isWeekend | 0.0% |
| categoryIndex | 0.0% |
| areaUtilizationPct | 0.0% |
| weatherMultiplier | 0.0% |
| festivalMultiplier | 0.0% |
| sameHourMedian | 0.0% |
| expectedDemand | 0.0% |
