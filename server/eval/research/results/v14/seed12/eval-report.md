# SurgeOps model evaluation

Generated 2026-12-23T09:10:36.358Z · model `gbm_pair_v12` · benchmark seed 12 · 14 days × 8 stores × 3 categories

## Scorecard (synthetic benchmark with known surges)

| Component | Metric | Score | Verdict |
| --- | --- | --- | --- |
| Surge detector | Accuracy | 94.6% | fair |
| Surge detector | Precision (alerts that were real surges) | 81.9% | good |
| Surge detector | Recall (surge hours caught) | 81.5% | good |
| Surge detector | F1 | 81.7% | good |
| Surge detector | ROC-AUC | 0.986 | good |
| Surge detector | Surge events caught (any hour) | 87.0% | fair |
| Demand forecast (ML) | Forecast accuracy (1 − WAPE) | 72.2% | fair |
| Demand forecast (ML) | Hit rate (within ±20% or ±2 units) | 68.3% | fair |
| Demand forecast (ML) | R² | 0.759 | fair |
| Demand forecast (ML) | Skill vs best naive (median5d) | +23.5% | good |
| Demand forecast (ML) | Surge early-warning F1 (next hour) | 51.6% | fair |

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
| Precision (alerts that were real surges) | 81.9% | 72.2% |
| Recall (surge hours caught) | 81.5% | 59.8% |
| F1 | 81.7% | 65.4% |
| Accuracy | 94.6% | 90.6% |
| Surge hours caught / missed / false alarms | 629 / 143 / 139 | 462 / 310 / 178 |
| ROC-AUC | 0.986 | 0.843 |
| PR-AUC (avg precision) | 0.954 | 0.599 |
| Precision outside festivals | 52.4% | 46.9% |
| Recall outside festivals | 78.1% | 80.1% |
| Surges caught in any hour | 87.0% | 88.0% |
| Surges caught in the first hour | 73.9% | 78.3% |
| False alarms per store per day | 1.29 | 1.78 |
| Near misses (+15–45%) wrongly flagged | 9.8% | 12.6% |
| Recall for rises of +50–100% | 71.9% | 31.5% |
| Recall for rises of +100–200% | 85.1% | 74.4% |
| Recall for rises of +200%+ | 98.1% | 96.3% |

High and critical alerts alone: precision 95.5%, recall 55.3%.

Most surge hours here are festival hours, and the festival calendar is one of the model's inputs. The rows outside festivals show what it does without that help.


## The old rule, in detail (surge ≥ +50% and z ≥ 2.5)

Still used for stores with less than five days of sales.

An alert needs demand to be at least +50% above normal **and** at least 2.5 standard deviations above it, so ordinary random variation doesn't count. "Normal" is the 5-day same-hour median, adjusted for the store's weekend-vs-weekday pattern. A rise that isn't significant in one hour can be confirmed by the last two hours together. As in production, festival and weather multipliers lower the threshold while they apply.

Scored 5,184 store × category × hour windows. The detector could give a verdict for 100.0% of them (the rest had no baseline history, which counts as "no alert").

|  | Actually surge | Actually normal |
| --- | --- | --- |
| **Alert raised** | 462 (true positive) | 178 (false alarm) |
| **No alert** | 310 (missed) | 4234 (true negative) |

| Metric | Value | Meaning |
| --- | --- | --- |
| Accuracy | 90.6% | share of all windows judged correctly (inflated by the many normal hours) |
| Precision | 72.2% | when it alerts, how often it is a real surge |
| Recall | 59.8% | share of real surge hours it alerts on |
| F1 | 65.4% | balance of precision and recall |
| Specificity | 96.0% | normal hours correctly left alone |
| Balanced accuracy | 77.9% | mean of recall and specificity |
| MCC | 0.604 | −1…1, robust to class imbalance |
| ROC-AUC (surge %) | 0.843 | how well surge % alone ranks surge hours above normal ones |
| ROC-AUC (significance score) | 0.856 | same, using the z-score |
| PR-AUC (avg precision) | 0.599 | threshold-free precision/recall quality |

### Events

| Metric | Value |
| --- | --- |
| Injected surge events | 92 |
| Caught (alert in any hour of the event) | 88.0% |
| Caught in the first hour | 78.3% |
| Mean delay to first alert | 0.11 h |
| False-alarm episodes | 128 |
| False alarms per store per day | 1.78 |
| Near-miss bumps (+15–45%) wrongly flagged | 12.6% |

### Recall by surge size

| True increase | Surge hours | Recall |
| --- | --- | --- |
| +50–100% | 317 | 31.5% |
| +100–200% | 348 | 74.4% |
| +200%+ | 107 | 96.3% |

### By store volume (normal units per hour)

| Volume | Windows | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| < 2 units/h | 692 | 100.0% | 5.2% | 9.8% | 0.00% |
| 2–8 units/h | 2102 | 67.5% | 54.8% | 60.5% | 4.58% |
| 8–25 units/h | 1721 | 76.6% | 78.0% | 77.3% | 4.32% |
| 25+ units/h | 669 | 71.1% | 80.2% | 75.3% | 5.81% |

### Threshold sweep

Same detector, different surge-% thresholds. The current setting is +50%; best F1 here is at **+40%** (F1 65.5%).

| Threshold | Accuracy | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| +20% | 90.3% | 69.5% | 61.7% | 65.3% | 4.74% |
| +30% | 90.3% | 70.1% | 61.0% | 65.2% | 4.56% |
| +40% | 90.5% | 71.4% | 60.5% | 65.5% | 4.24% |
| +50% (current) | 90.6% | 72.2% | 59.8% | 65.4% | 4.03% |
| +60% | 90.7% | 73.6% | 58.2% | 65.0% | 3.65% |
| +70% | 90.7% | 74.8% | 57.0% | 64.7% | 3.35% |
| +80% | 90.9% | 76.6% | 56.0% | 64.7% | 2.99% |
| +90% | 91.0% | 78.2% | 54.8% | 64.4% | 2.67% |
| +100% | 90.9% | 78.5% | 53.4% | 63.5% | 2.56% |
| +110% | 91.1% | 80.7% | 52.6% | 63.7% | 2.20% |
| +120% | 90.9% | 80.8% | 50.8% | 62.4% | 2.11% |
| +130% | 90.9% | 82.0% | 49.5% | 61.7% | 1.90% |
| +140% | 90.8% | 83.3% | 47.9% | 60.9% | 1.68% |
| +150% | 90.6% | 83.4% | 46.2% | 59.5% | 1.61% |

### Significance check strictness

At the +50% threshold, requiring demand to be at least N standard deviations above normal. z ≥ 0 means the percentage alone decides.

| Min z-score | Accuracy | Precision | Recall | F1 | Surge events caught |
| --- | --- | --- | --- | --- | --- |
| 0 (percentage only) | 81.4% | 43.1% | 76.7% | 55.1% | 97.8% |
| 1 | 84.0% | 47.6% | 75.0% | 58.2% | 96.7% |
| 1.5 | 87.1% | 55.1% | 71.5% | 62.2% | 95.7% |
| 2 | 89.4% | 63.9% | 65.8% | 64.8% | 93.5% |
| 2.5 (current) | 90.6% | 72.2% | 59.8% | 65.4% | 88.0% |
| 3 | 91.3% | 81.2% | 54.3% | 65.1% | 81.5% |

## Demand forecast model — synthetic benchmark

Rolling-origin backtest: 4 retrain-and-forecast rounds, each trained like production (last 14 days, recency-weighted, two boosters, averaged) and then forecasting the next 24 h it never saw. 2,304 hourly predictions in total.

| Forecaster | MAE | RMSE | WAPE | Accuracy (1−WAPE) | Hit rate ±20%/±2 | R² | Bias |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ML model (two boosters, averaged)** | 3.87 | 9.59 | 27.8% | 72.2% | 68.3% | 0.759 | -0.53 |
| Naive: same as last hour | 5.56 | 12.09 | 40.0% | 60.0% | 52.0% | 0.617 | 0.04 |
| Naive: same hour yesterday | 7.13 | 16.37 | 51.3% | 48.7% | 49.7% | 0.298 | 1.02 |
| Naive: 5-day same-hour median | 5.06 | 12.79 | 36.4% | 63.6% | 57.5% | 0.571 | -1.49 |
| *Oracle: knows the true rate (best achievable)* | 2.53 | 3.69 | 18.2% | 81.8% | 75.5% | 0.964 | 0.04 |

Mean actual demand: 13.91 units/hour. Bias > 0 means over-forecasting.

Hourly order counts are noisy, so even a perfect model has MAE ≈ 2.53 (the oracle row). The model captures **+47.1%** of the possible improvement from the best naive forecast (5.06) down to that floor.

**Skill score** (1 − MAE_model / MAE_naive; > 0 means the model beats that naive forecast): vs last hour +30.4%, vs same hour yesterday +45.7%, vs 5-day median +23.5%.

### During surges vs normal hours

| Hours | n | Model MAE | Model bias | Model accuracy | Last-hour MAE |
| --- | --- | --- | --- | --- | --- |
| Surge hours | 371 | 9.02 | -6.12 | 64.9% | 10.56 |
| Normal hours | 1933 | 2.88 | 0.54 | 75.3% | 4.60 |

Negative bias during surges means the model under-forecasts exactly when the transfer quantity matters most.

### Surge early warning (what-if)

Flag "surge next hour" when the forecast is ≥ 1.5× the 5-day normal. Production does not do this: alerts come from the surge model, and early warnings from how long the stock will last (`engine/recommender/transferPlanner.js`).

| Flag source | Precision | Recall | F1 | Accuracy |
| --- | --- | --- | --- | --- |
| ML forecast | 49.5% | 53.9% | 51.6% | 83.7% |
| Last hour persists | 37.9% | 58.2% | 45.9% | 77.9% |

### By category

| Category | n | MAE | Accuracy (1−WAPE) | R² |
| --- | --- | --- | --- | --- |
| beverages | 768 | 4.39 | 73.5% | 0.781 |
| snacks | 768 | 4.55 | 70.9% | 0.725 |
| essentials | 768 | 2.66 | 71.9% | 0.819 |

### Is the model's confidence meaningful?

Confidence is the model's estimated chance that the actual lands within ±20% or ±2 units of the forecast (a "hit"). It is calibrated when that matches how often forecasts actually hit: mean confidence **70.9%** vs actual hit rate **68.3%**.

Spearman correlation between confidence and error: absolute error **-0.332**, relative error **0.163**. Negative means higher confidence goes with smaller errors. Relative error is the fairer test, because absolute error grows with store volume.

| Confidence tercile | Mean confidence | Actual hit rate | MAE | WAPE |
| --- | --- | --- | --- | --- |
| Low | 55% | 53% | 3.92 | 27.2% |
| Mid | 69% | 65% | 4.97 | 24.6% |
| High | 89% | 87% | 2.72 | 38.3% |

### What the model relies on (feature importance)

| Feature | Importance |
| --- | --- |
| profileDemand | 97.2% |
| recentVsProfile | 0.9% |
| thirdHourVsProfile | 0.8% |
| hourOfDay | 0.2% |
| sameHourMedian | 0.2% |
| priorVelocity | 0.2% |
| weekdayVsUsual | 0.2% |
| expectedDemand | 0.1% |
| dayOfWeek | 0.0% |
| isWeekend | 0.0% |
| categoryIndex | 0.0% |
| areaUtilizationPct | 0.0% |
| weatherMultiplier | 0.0% |
| festivalMultiplier | 0.0% |
| recentVelocity | 0.0% |
| priorVsProfile | 0.0% |
| sameHourLastWeek | 0.0% |
