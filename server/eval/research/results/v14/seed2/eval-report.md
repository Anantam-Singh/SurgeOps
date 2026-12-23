# SurgeOps model evaluation

Generated 2026-12-23T09:10:36.253Z · model `gbm_pair_v12` · benchmark seed 2 · 14 days × 8 stores × 3 categories

## Scorecard (synthetic benchmark with known surges)

| Component | Metric | Score | Verdict |
| --- | --- | --- | --- |
| Surge detector | Accuracy | 94.5% | fair |
| Surge detector | Precision (alerts that were real surges) | 82.9% | good |
| Surge detector | Recall (surge hours caught) | 81.8% | good |
| Surge detector | F1 | 82.3% | good |
| Surge detector | ROC-AUC | 0.981 | good |
| Surge detector | Surge events caught (any hour) | 92.7% | good |
| Demand forecast (ML) | Forecast accuracy (1 − WAPE) | 73.6% | fair |
| Demand forecast (ML) | Hit rate (within ±20% or ±2 units) | 69.1% | fair |
| Demand forecast (ML) | R² | 0.773 | fair |
| Demand forecast (ML) | Skill vs best naive (median5d) | +28.7% | good |
| Demand forecast (ML) | Surge early-warning F1 (next hour) | 56.2% | fair |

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
| Precision (alerts that were real surges) | 82.9% | 75.7% |
| Recall (surge hours caught) | 81.8% | 61.7% |
| F1 | 82.3% | 68.0% |
| Accuracy | 94.5% | 90.9% |
| Surge hours caught / missed / false alarms | 664 / 148 / 137 | 501 / 311 / 161 |
| ROC-AUC | 0.981 | 0.854 |
| PR-AUC (avg precision) | 0.950 | 0.639 |
| Precision outside festivals | 57.3% | 53.5% |
| Recall outside festivals | 78.0% | 78.4% |
| Surges caught in any hour | 92.7% | 88.5% |
| Surges caught in the first hour | 75.0% | 67.7% |
| False alarms per store per day | 1.33 | 1.74 |
| Near misses (+15–45%) wrongly flagged | 11.1% | 12.8% |
| Recall for rises of +50–100% | 72.7% | 35.1% |
| Recall for rises of +100–200% | 85.6% | 75.1% |
| Recall for rises of +200%+ | 95.8% | 95.8% |

High and critical alerts alone: precision 98.0%, recall 54.9%.

Most surge hours here are festival hours, and the festival calendar is one of the model's inputs. The rows outside festivals show what it does without that help.


## The old rule, in detail (surge ≥ +50% and z ≥ 2.5)

Still used for stores with less than five days of sales.

An alert needs demand to be at least +50% above normal **and** at least 2.5 standard deviations above it, so ordinary random variation doesn't count. "Normal" is the 5-day same-hour median, adjusted for the store's weekend-vs-weekday pattern. A rise that isn't significant in one hour can be confirmed by the last two hours together. As in production, festival and weather multipliers lower the threshold while they apply.

Scored 5,184 store × category × hour windows. The detector could give a verdict for 100.0% of them (the rest had no baseline history, which counts as "no alert").

|  | Actually surge | Actually normal |
| --- | --- | --- |
| **Alert raised** | 501 (true positive) | 161 (false alarm) |
| **No alert** | 311 (missed) | 4211 (true negative) |

| Metric | Value | Meaning |
| --- | --- | --- |
| Accuracy | 90.9% | share of all windows judged correctly (inflated by the many normal hours) |
| Precision | 75.7% | when it alerts, how often it is a real surge |
| Recall | 61.7% | share of real surge hours it alerts on |
| F1 | 68.0% | balance of precision and recall |
| Specificity | 96.3% | normal hours correctly left alone |
| Balanced accuracy | 79.0% | mean of recall and specificity |
| MCC | 0.632 | −1…1, robust to class imbalance |
| ROC-AUC (surge %) | 0.854 | how well surge % alone ranks surge hours above normal ones |
| ROC-AUC (significance score) | 0.867 | same, using the z-score |
| PR-AUC (avg precision) | 0.639 | threshold-free precision/recall quality |

### Events

| Metric | Value |
| --- | --- |
| Injected surge events | 96 |
| Caught (alert in any hour of the event) | 88.5% |
| Caught in the first hour | 67.7% |
| Mean delay to first alert | 0.25 h |
| False-alarm episodes | 125 |
| False alarms per store per day | 1.74 |
| Near-miss bumps (+15–45%) wrongly flagged | 12.8% |

### Recall by surge size

| True increase | Surge hours | Recall |
| --- | --- | --- |
| +50–100% | 333 | 35.1% |
| +100–200% | 361 | 75.1% |
| +200%+ | 118 | 95.8% |

### By store volume (normal units per hour)

| Volume | Windows | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| < 2 units/h | 692 | 83.3% | 9.8% | 17.5% | 0.34% |
| 2–8 units/h | 2102 | 74.9% | 57.7% | 65.2% | 3.28% |
| 8–25 units/h | 1721 | 76.0% | 76.0% | 76.0% | 4.98% |
| 25+ units/h | 669 | 75.6% | 82.6% | 78.9% | 5.18% |

### Threshold sweep

Same detector, different surge-% thresholds. The current setting is +50%; best F1 here is at **+40%** (F1 68.1%).

| Threshold | Accuracy | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| +20% | 90.3% | 71.9% | 62.9% | 67.1% | 4.57% |
| +30% | 90.6% | 73.3% | 62.7% | 67.6% | 4.23% |
| +40% | 90.8% | 74.6% | 62.6% | 68.1% | 3.96% |
| +50% (current) | 90.9% | 75.7% | 61.7% | 68.0% | 3.68% |
| +60% | 91.0% | 76.8% | 60.6% | 67.7% | 3.41% |
| +70% | 91.0% | 77.7% | 59.6% | 67.5% | 3.18% |
| +80% | 91.0% | 78.9% | 58.1% | 67.0% | 2.88% |
| +90% | 91.1% | 80.7% | 56.5% | 66.5% | 2.52% |
| +100% | 91.1% | 81.9% | 55.3% | 66.0% | 2.26% |
| +110% | 91.0% | 83.0% | 53.9% | 65.4% | 2.06% |
| +120% | 91.0% | 84.2% | 52.0% | 64.3% | 1.81% |
| +130% | 90.8% | 84.9% | 50.5% | 63.3% | 1.67% |
| +140% | 90.6% | 84.9% | 48.5% | 61.8% | 1.60% |
| +150% | 90.5% | 85.7% | 47.4% | 61.1% | 1.46% |

### Significance check strictness

At the +50% threshold, requiring demand to be at least N standard deviations above normal. z ≥ 0 means the percentage alone decides.

| Min z-score | Accuracy | Precision | Recall | F1 | Surge events caught |
| --- | --- | --- | --- | --- | --- |
| 0 (percentage only) | 81.2% | 44.5% | 79.6% | 57.0% | 94.8% |
| 1 | 84.0% | 49.3% | 77.3% | 60.2% | 94.8% |
| 1.5 | 87.2% | 57.2% | 73.3% | 64.2% | 94.8% |
| 2 | 90.0% | 68.1% | 68.2% | 68.1% | 91.7% |
| 2.5 (current) | 90.9% | 75.7% | 61.7% | 68.0% | 88.5% |
| 3 | 91.1% | 81.7% | 55.7% | 66.2% | 85.4% |

## Demand forecast model — synthetic benchmark

Rolling-origin backtest: 4 retrain-and-forecast rounds, each trained like production (last 14 days, recency-weighted, two boosters, averaged) and then forecasting the next 24 h it never saw. 2,304 hourly predictions in total.

| Forecaster | MAE | RMSE | WAPE | Accuracy (1−WAPE) | Hit rate ±20%/±2 | R² | Bias |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ML model (two boosters, averaged)** | 3.69 | 9.30 | 26.4% | 73.6% | 69.1% | 0.773 | -0.58 |
| Naive: same as last hour | 5.31 | 11.54 | 38.1% | 61.9% | 52.7% | 0.650 | 0.01 |
| Naive: same hour yesterday | 7.55 | 17.14 | 54.1% | 45.9% | 47.3% | 0.228 | 1.11 |
| Naive: 5-day same-hour median | 5.17 | 12.70 | 37.1% | 62.9% | 58.5% | 0.576 | -1.62 |
| *Oracle: knows the true rate (best achievable)* | 2.51 | 3.72 | 18.0% | 82.0% | 76.1% | 0.964 | 0.13 |

Mean actual demand: 13.95 units/hour. Bias > 0 means over-forecasting.

Hourly order counts are noisy, so even a perfect model has MAE ≈ 2.51 (the oracle row). The model captures **+55.9%** of the possible improvement from the best naive forecast (5.17) down to that floor.

**Skill score** (1 − MAE_model / MAE_naive; > 0 means the model beats that naive forecast): vs last hour +30.6%, vs same hour yesterday +51.2%, vs 5-day median +28.7%.

### During surges vs normal hours

| Hours | n | Model MAE | Model bias | Model accuracy | Last-hour MAE |
| --- | --- | --- | --- | --- | --- |
| Surge hours | 374 | 8.62 | -6.07 | 67.1% | 10.32 |
| Normal hours | 1930 | 2.73 | 0.48 | 76.4% | 4.34 |

Negative bias during surges means the model under-forecasts exactly when the transfer quantity matters most.

### Surge early warning (what-if)

Flag "surge next hour" when the forecast is ≥ 1.5× the 5-day normal. Production does not do this: alerts come from the surge model, and early warnings from how long the stock will last (`engine/recommender/transferPlanner.js`).

| Flag source | Precision | Recall | F1 | Accuracy |
| --- | --- | --- | --- | --- |
| ML forecast | 52.7% | 60.2% | 56.2% | 84.8% |
| Last hour persists | 37.8% | 60.2% | 46.4% | 77.5% |

### By category

| Category | n | MAE | Accuracy (1−WAPE) | R² |
| --- | --- | --- | --- | --- |
| beverages | 768 | 4.64 | 72.9% | 0.718 |
| snacks | 768 | 3.38 | 76.3% | 0.852 |
| essentials | 768 | 3.04 | 70.9% | 0.764 |

### Is the model's confidence meaningful?

Confidence is the model's estimated chance that the actual lands within ±20% or ±2 units of the forecast (a "hit"). It is calibrated when that matches how often forecasts actually hit: mean confidence **69.7%** vs actual hit rate **69.1%**.

Spearman correlation between confidence and error: absolute error **-0.357**, relative error **0.184**. Negative means higher confidence goes with smaller errors. Relative error is the fairer test, because absolute error grows with store volume.

| Confidence tercile | Mean confidence | Actual hit rate | MAE | WAPE |
| --- | --- | --- | --- | --- |
| Low | 53% | 55% | 3.72 | 25.2% |
| Mid | 67% | 65% | 5.18 | 24.4% |
| High | 89% | 87% | 2.15 | 36.7% |

### What the model relies on (feature importance)

| Feature | Importance |
| --- | --- |
| profileDemand | 95.1% |
| recentVsProfile | 1.7% |
| priorVelocity | 0.8% |
| priorVsProfile | 0.5% |
| sameHourLastWeek | 0.4% |
| dayOfWeek | 0.2% |
| isWeekend | 0.2% |
| recentVelocity | 0.2% |
| sameHourMedian | 0.2% |
| thirdHourVsProfile | 0.2% |
| hourOfDay | 0.1% |
| categoryIndex | 0.1% |
| expectedDemand | 0.1% |
| weekdayVsUsual | 0.1% |
| areaUtilizationPct | 0.0% |
| weatherMultiplier | 0.0% |
| festivalMultiplier | 0.0% |
