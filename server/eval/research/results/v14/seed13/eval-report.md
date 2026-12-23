# SurgeOps model evaluation

Generated 2026-12-23T09:11:51.108Z · model `gbm_pair_v12` · benchmark seed 13 · 14 days × 8 stores × 3 categories

## Scorecard (synthetic benchmark with known surges)

| Component | Metric | Score | Verdict |
| --- | --- | --- | --- |
| Surge detector | Accuracy | 94.2% | fair |
| Surge detector | Precision (alerts that were real surges) | 80.4% | good |
| Surge detector | Recall (surge hours caught) | 80.1% | good |
| Surge detector | F1 | 80.2% | good |
| Surge detector | ROC-AUC | 0.983 | good |
| Surge detector | Surge events caught (any hour) | 86.2% | fair |
| Demand forecast (ML) | Forecast accuracy (1 − WAPE) | 72.6% | fair |
| Demand forecast (ML) | Hit rate (within ±20% or ±2 units) | 68.6% | fair |
| Demand forecast (ML) | R² | 0.730 | fair |
| Demand forecast (ML) | Skill vs best naive (median5d) | +27.2% | good |
| Demand forecast (ML) | Surge early-warning F1 (next hour) | 57.1% | fair |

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
| Precision (alerts that were real surges) | 80.4% | 70.9% |
| Recall (surge hours caught) | 80.1% | 61.4% |
| F1 | 80.2% | 65.8% |
| Accuracy | 94.2% | 90.7% |
| Surge hours caught / missed / false alarms | 606 / 151 / 148 | 465 / 292 / 191 |
| ROC-AUC | 0.983 | 0.839 |
| PR-AUC (avg precision) | 0.955 | 0.611 |
| Precision outside festivals | 49.0% | 43.8% |
| Recall outside festivals | 78.5% | 82.3% |
| Surges caught in any hour | 86.2% | 88.5% |
| Surges caught in the first hour | 74.7% | 82.8% |
| False alarms per store per day | 1.40 | 1.94 |
| Near misses (+15–45%) wrongly flagged | 10.1% | 13.4% |
| Recall for rises of +50–100% | 67.8% | 34.2% |
| Recall for rises of +100–200% | 85.7% | 74.1% |
| Recall for rises of +200%+ | 96.5% | 97.4% |

High and critical alerts alone: precision 98.2%, recall 56.7%.

Most surge hours here are festival hours, and the festival calendar is one of the model's inputs. The rows outside festivals show what it does without that help.


## The old rule, in detail (surge ≥ +50% and z ≥ 2.5)

Still used for stores with less than five days of sales.

An alert needs demand to be at least +50% above normal **and** at least 2.5 standard deviations above it, so ordinary random variation doesn't count. "Normal" is the 5-day same-hour median, adjusted for the store's weekend-vs-weekday pattern. A rise that isn't significant in one hour can be confirmed by the last two hours together. As in production, festival and weather multipliers lower the threshold while they apply.

Scored 5,184 store × category × hour windows. The detector could give a verdict for 100.0% of them (the rest had no baseline history, which counts as "no alert").

|  | Actually surge | Actually normal |
| --- | --- | --- |
| **Alert raised** | 465 (true positive) | 191 (false alarm) |
| **No alert** | 292 (missed) | 4236 (true negative) |

| Metric | Value | Meaning |
| --- | --- | --- |
| Accuracy | 90.7% | share of all windows judged correctly (inflated by the many normal hours) |
| Precision | 70.9% | when it alerts, how often it is a real surge |
| Recall | 61.4% | share of real surge hours it alerts on |
| F1 | 65.8% | balance of precision and recall |
| Specificity | 95.7% | normal hours correctly left alone |
| Balanced accuracy | 78.6% | mean of recall and specificity |
| MCC | 0.607 | −1…1, robust to class imbalance |
| ROC-AUC (surge %) | 0.839 | how well surge % alone ranks surge hours above normal ones |
| ROC-AUC (significance score) | 0.850 | same, using the z-score |
| PR-AUC (avg precision) | 0.611 | threshold-free precision/recall quality |

### Events

| Metric | Value |
| --- | --- |
| Injected surge events | 87 |
| Caught (alert in any hour of the event) | 88.5% |
| Caught in the first hour | 82.8% |
| Mean delay to first alert | 0.09 h |
| False-alarm episodes | 140 |
| False alarms per store per day | 1.94 |
| Near-miss bumps (+15–45%) wrongly flagged | 13.4% |

### Recall by surge size

| True increase | Surge hours | Recall |
| --- | --- | --- |
| +50–100% | 307 | 34.2% |
| +100–200% | 336 | 74.1% |
| +200%+ | 114 | 97.4% |

### By store volume (normal units per hour)

| Volume | Windows | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| < 2 units/h | 692 | 100.0% | 10.2% | 18.5% | 0.00% |
| 2–8 units/h | 2102 | 71.3% | 55.3% | 62.3% | 3.85% |
| 8–25 units/h | 1721 | 72.9% | 80.0% | 76.3% | 5.18% |
| 25+ units/h | 669 | 63.5% | 84.2% | 72.4% | 8.01% |

### Threshold sweep

Same detector, different surge-% thresholds. The current setting is +50%; best F1 here is at **+80%** (F1 66.8%).

| Threshold | Accuracy | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| +20% | 90.3% | 68.2% | 63.4% | 65.7% | 5.06% |
| +30% | 90.3% | 68.5% | 62.5% | 65.3% | 4.92% |
| +40% | 90.5% | 69.8% | 62.1% | 65.7% | 4.59% |
| +50% (current) | 90.7% | 70.9% | 61.4% | 65.8% | 4.31% |
| +60% | 90.9% | 72.5% | 60.6% | 66.0% | 3.93% |
| +70% | 91.1% | 74.3% | 60.2% | 66.5% | 3.57% |
| +80% | 91.4% | 76.6% | 59.2% | 66.8% | 3.09% |
| +90% | 91.4% | 77.5% | 57.7% | 66.2% | 2.87% |
| +100% | 91.4% | 78.9% | 56.4% | 65.8% | 2.58% |
| +110% | 91.4% | 80.4% | 54.6% | 65.0% | 2.28% |
| +120% | 91.3% | 81.4% | 52.6% | 63.9% | 2.06% |
| +130% | 91.3% | 82.3% | 51.1% | 63.1% | 1.87% |
| +140% | 91.1% | 82.6% | 49.4% | 61.8% | 1.78% |
| +150% | 91.1% | 83.7% | 48.7% | 61.6% | 1.63% |

### Significance check strictness

At the +50% threshold, requiring demand to be at least N standard deviations above normal. z ≥ 0 means the percentage alone decides.

| Min z-score | Accuracy | Precision | Recall | F1 | Surge events caught |
| --- | --- | --- | --- | --- | --- |
| 0 (percentage only) | 80.3% | 40.8% | 76.8% | 53.3% | 95.4% |
| 1 | 83.5% | 45.9% | 74.2% | 56.7% | 94.3% |
| 1.5 | 86.4% | 52.6% | 70.5% | 60.3% | 92.0% |
| 2 | 89.1% | 62.1% | 64.9% | 63.4% | 92.0% |
| 2.5 (current) | 90.7% | 70.9% | 61.4% | 65.8% | 88.5% |
| 3 | 91.5% | 78.0% | 58.1% | 66.6% | 87.4% |

## Demand forecast model — synthetic benchmark

Rolling-origin backtest: 4 retrain-and-forecast rounds, each trained like production (last 14 days, recency-weighted, two boosters, averaged) and then forecasting the next 24 h it never saw. 2,304 hourly predictions in total.

| Forecaster | MAE | RMSE | WAPE | Accuracy (1−WAPE) | Hit rate ±20%/±2 | R² | Bias |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ML model (two boosters, averaged)** | 3.83 | 10.50 | 27.4% | 72.6% | 68.6% | 0.730 | -0.71 |
| Naive: same as last hour | 5.48 | 12.14 | 39.2% | 60.8% | 52.1% | 0.640 | 0.04 |
| Naive: same hour yesterday | 7.57 | 20.02 | 54.1% | 45.9% | 49.6% | 0.020 | 1.18 |
| Naive: 5-day same-hour median | 5.26 | 14.64 | 37.6% | 62.4% | 58.8% | 0.476 | -1.65 |
| *Oracle: knows the true rate (best achievable)* | 2.54 | 3.75 | 18.2% | 81.8% | 75.0% | 0.966 | -0.10 |

Mean actual demand: 13.99 units/hour. Bias > 0 means over-forecasting.

Hourly order counts are noisy, so even a perfect model has MAE ≈ 2.54 (the oracle row). The model captures **+52.7%** of the possible improvement from the best naive forecast (5.26) down to that floor.

**Skill score** (1 − MAE_model / MAE_naive; > 0 means the model beats that naive forecast): vs last hour +30.1%, vs same hour yesterday +49.4%, vs 5-day median +27.2%.

### During surges vs normal hours

| Hours | n | Model MAE | Model bias | Model accuracy | Last-hour MAE |
| --- | --- | --- | --- | --- | --- |
| Surge hours | 347 | 9.72 | -6.30 | 62.7% | 11.53 |
| Normal hours | 1957 | 2.78 | 0.28 | 76.5% | 4.41 |

Negative bias during surges means the model under-forecasts exactly when the transfer quantity matters most.

### Surge early warning (what-if)

Flag "surge next hour" when the forecast is ≥ 1.5× the 5-day normal. Production does not do this: alerts come from the surge model, and early warnings from how long the stock will last (`engine/recommender/transferPlanner.js`).

| Flag source | Precision | Recall | F1 | Accuracy |
| --- | --- | --- | --- | --- |
| ML forecast | 53.0% | 62.0% | 57.1% | 86.0% |
| Last hour persists | 38.2% | 62.2% | 47.3% | 79.1% |

### By category

| Category | n | MAE | Accuracy (1−WAPE) | R² |
| --- | --- | --- | --- | --- |
| beverages | 768 | 4.10 | 75.0% | 0.816 |
| snacks | 768 | 4.70 | 71.0% | 0.658 |
| essentials | 768 | 2.69 | 71.5% | 0.830 |

### Is the model's confidence meaningful?

Confidence is the model's estimated chance that the actual lands within ±20% or ±2 units of the forecast (a "hit"). It is calibrated when that matches how often forecasts actually hit: mean confidence **70.4%** vs actual hit rate **68.6%**.

Spearman correlation between confidence and error: absolute error **-0.354**, relative error **0.151**. Negative means higher confidence goes with smaller errors. Relative error is the fairer test, because absolute error grows with store volume.

| Confidence tercile | Mean confidence | Actual hit rate | MAE | WAPE |
| --- | --- | --- | --- | --- |
| Low | 54% | 53% | 3.76 | 25.8% |
| Mid | 68% | 67% | 4.73 | 23.6% |
| High | 89% | 86% | 2.99 | 40.6% |

### What the model relies on (feature importance)

| Feature | Importance |
| --- | --- |
| profileDemand | 94.1% |
| recentVsProfile | 3.0% |
| priorVelocity | 0.8% |
| thirdHourVsProfile | 0.4% |
| recentVelocity | 0.3% |
| sameHourMedian | 0.3% |
| priorVsProfile | 0.3% |
| weekdayVsUsual | 0.3% |
| hourOfDay | 0.2% |
| dayOfWeek | 0.1% |
| categoryIndex | 0.1% |
| areaUtilizationPct | 0.1% |
| festivalMultiplier | 0.1% |
| expectedDemand | 0.1% |
| isWeekend | 0.0% |
| weatherMultiplier | 0.0% |
| sameHourLastWeek | 0.0% |
