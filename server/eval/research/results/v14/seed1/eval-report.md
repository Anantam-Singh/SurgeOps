# SurgeOps model evaluation

Generated 2026-12-23T09:10:36.229Z · model `gbm_pair_v12` · benchmark seed 1 · 14 days × 8 stores × 3 categories

## Scorecard (synthetic benchmark with known surges)

| Component | Metric | Score | Verdict |
| --- | --- | --- | --- |
| Surge detector | Accuracy | 94.8% | fair |
| Surge detector | Precision (alerts that were real surges) | 83.4% | good |
| Surge detector | Recall (surge hours caught) | 82.7% | good |
| Surge detector | F1 | 83.0% | good |
| Surge detector | ROC-AUC | 0.987 | good |
| Surge detector | Surge events caught (any hour) | 93.2% | good |
| Demand forecast (ML) | Forecast accuracy (1 − WAPE) | 73.4% | fair |
| Demand forecast (ML) | Hit rate (within ±20% or ±2 units) | 66.7% | fair |
| Demand forecast (ML) | R² | 0.820 | good |
| Demand forecast (ML) | Skill vs best naive (median5d) | +25.6% | good |
| Demand forecast (ML) | Surge early-warning F1 (next hour) | 55.1% | fair |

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
| Precision (alerts that were real surges) | 83.4% | 73.4% |
| Recall (surge hours caught) | 82.7% | 60.2% |
| F1 | 83.0% | 66.1% |
| Accuracy | 94.8% | 90.6% |
| Surge hours caught / missed / false alarms | 656 / 137 / 131 | 477 / 316 / 173 |
| ROC-AUC | 0.987 | 0.838 |
| PR-AUC (avg precision) | 0.961 | 0.614 |
| Precision outside festivals | 58.0% | 49.6% |
| Recall outside festivals | 83.4% | 78.3% |
| Surges caught in any hour | 93.2% | 88.6% |
| Surges caught in the first hour | 78.4% | 73.9% |
| False alarms per store per day | 1.29 | 1.78 |
| Near misses (+15–45%) wrongly flagged | 10.0% | 15.3% |
| Recall for rises of +50–100% | 73.4% | 37.3% |
| Recall for rises of +100–200% | 86.2% | 70.0% |
| Recall for rises of +200%+ | 99.0% | 95.2% |

High and critical alerts alone: precision 98.7%, recall 56.6%.

Most surge hours here are festival hours, and the festival calendar is one of the model's inputs. The rows outside festivals show what it does without that help.


## The old rule, in detail (surge ≥ +50% and z ≥ 2.5)

Still used for stores with less than five days of sales.

An alert needs demand to be at least +50% above normal **and** at least 2.5 standard deviations above it, so ordinary random variation doesn't count. "Normal" is the 5-day same-hour median, adjusted for the store's weekend-vs-weekday pattern. A rise that isn't significant in one hour can be confirmed by the last two hours together. As in production, festival and weather multipliers lower the threshold while they apply.

Scored 5,184 store × category × hour windows. The detector could give a verdict for 100.0% of them (the rest had no baseline history, which counts as "no alert").

|  | Actually surge | Actually normal |
| --- | --- | --- |
| **Alert raised** | 477 (true positive) | 173 (false alarm) |
| **No alert** | 316 (missed) | 4218 (true negative) |

| Metric | Value | Meaning |
| --- | --- | --- |
| Accuracy | 90.6% | share of all windows judged correctly (inflated by the many normal hours) |
| Precision | 73.4% | when it alerts, how often it is a real surge |
| Recall | 60.2% | share of real surge hours it alerts on |
| F1 | 66.1% | balance of precision and recall |
| Specificity | 96.1% | normal hours correctly left alone |
| Balanced accuracy | 78.1% | mean of recall and specificity |
| MCC | 0.611 | −1…1, robust to class imbalance |
| ROC-AUC (surge %) | 0.838 | how well surge % alone ranks surge hours above normal ones |
| ROC-AUC (significance score) | 0.849 | same, using the z-score |
| PR-AUC (avg precision) | 0.614 | threshold-free precision/recall quality |

### Events

| Metric | Value |
| --- | --- |
| Injected surge events | 88 |
| Caught (alert in any hour of the event) | 88.6% |
| Caught in the first hour | 73.9% |
| Mean delay to first alert | 0.21 h |
| False-alarm episodes | 128 |
| False alarms per store per day | 1.78 |
| Near-miss bumps (+15–45%) wrongly flagged | 15.3% |

### Recall by surge size

| True increase | Surge hours | Recall |
| --- | --- | --- |
| +50–100% | 319 | 37.3% |
| +100–200% | 370 | 70.0% |
| +200%+ | 104 | 95.2% |

### By store volume (normal units per hour)

| Volume | Windows | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| < 2 units/h | 692 | 100.0% | 8.9% | 16.4% | 0.00% |
| 2–8 units/h | 2102 | 72.7% | 51.8% | 60.5% | 3.68% |
| 8–25 units/h | 1721 | 74.6% | 80.9% | 77.7% | 4.93% |
| 25+ units/h | 669 | 69.7% | 86.5% | 77.2% | 6.28% |

### Threshold sweep

Same detector, different surge-% thresholds. The current setting is +50%; best F1 here is at **+50%** (F1 66.1%).

| Threshold | Accuracy | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| +20% | 90.1% | 70.5% | 61.2% | 65.5% | 4.62% |
| +30% | 90.3% | 71.4% | 60.9% | 65.8% | 4.40% |
| +40% | 90.5% | 72.7% | 60.5% | 66.1% | 4.10% |
| +50% (current) | 90.6% | 73.4% | 60.2% | 66.1% | 3.94% |
| +60% | 90.5% | 74.2% | 58.5% | 65.4% | 3.67% |
| +70% | 90.8% | 76.5% | 57.8% | 65.8% | 3.21% |
| +80% | 91.0% | 78.5% | 57.0% | 66.0% | 2.82% |
| +90% | 91.1% | 80.1% | 55.4% | 65.5% | 2.48% |
| +100% | 91.1% | 81.4% | 54.1% | 65.0% | 2.23% |
| +110% | 91.0% | 82.5% | 52.5% | 64.1% | 2.00% |
| +120% | 90.8% | 82.6% | 50.3% | 62.5% | 1.91% |
| +130% | 90.7% | 83.1% | 48.9% | 61.6% | 1.80% |
| +140% | 90.5% | 83.6% | 47.5% | 60.6% | 1.69% |
| +150% | 90.5% | 83.7% | 46.8% | 60.0% | 1.64% |

### Significance check strictness

At the +50% threshold, requiring demand to be at least N standard deviations above normal. z ≥ 0 means the percentage alone decides.

| Min z-score | Accuracy | Precision | Recall | F1 | Surge events caught |
| --- | --- | --- | --- | --- | --- |
| 0 (percentage only) | 80.9% | 43.0% | 76.8% | 55.2% | 95.5% |
| 1 | 83.5% | 47.5% | 74.0% | 57.9% | 94.3% |
| 1.5 | 86.7% | 55.0% | 71.1% | 62.0% | 93.2% |
| 2 | 89.2% | 64.2% | 66.1% | 65.1% | 92.0% |
| 2.5 (current) | 90.6% | 73.4% | 60.2% | 66.1% | 88.6% |
| 3 | 91.3% | 81.4% | 56.1% | 66.4% | 87.5% |

## Demand forecast model — synthetic benchmark

Rolling-origin backtest: 4 retrain-and-forecast rounds, each trained like production (last 14 days, recency-weighted, two boosters, averaged) and then forecasting the next 24 h it never saw. 2,304 hourly predictions in total.

| Forecaster | MAE | RMSE | WAPE | Accuracy (1−WAPE) | Hit rate ±20%/±2 | R² | Bias |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ML model (two boosters, averaged)** | 3.63 | 7.07 | 26.6% | 73.4% | 66.7% | 0.820 | -0.37 |
| Naive: same as last hour | 5.28 | 9.69 | 38.7% | 61.3% | 52.0% | 0.661 | 0.01 |
| Naive: same hour yesterday | 7.13 | 14.71 | 52.2% | 47.8% | 48.9% | 0.219 | 1.24 |
| Naive: 5-day same-hour median | 4.89 | 9.66 | 35.8% | 64.2% | 57.9% | 0.663 | -1.39 |
| *Oracle: knows the true rate (best achievable)* | 2.59 | 3.79 | 18.9% | 81.1% | 74.0% | 0.948 | 0.02 |

Mean actual demand: 13.66 units/hour. Bias > 0 means over-forecasting.

Hourly order counts are noisy, so even a perfect model has MAE ≈ 2.59 (the oracle row). The model captures **+54.5%** of the possible improvement from the best naive forecast (4.89) down to that floor.

**Skill score** (1 − MAE_model / MAE_naive; > 0 means the model beats that naive forecast): vs last hour +31.2%, vs same hour yesterday +49.0%, vs 5-day median +25.6%.

### During surges vs normal hours

| Hours | n | Model MAE | Model bias | Model accuracy | Last-hour MAE |
| --- | --- | --- | --- | --- | --- |
| Surge hours | 390 | 7.71 | -4.36 | 66.6% | 8.93 |
| Normal hours | 1914 | 2.80 | 0.44 | 76.1% | 4.54 |

Negative bias during surges means the model under-forecasts exactly when the transfer quantity matters most.

### Surge early warning (what-if)

Flag "surge next hour" when the forecast is ≥ 1.5× the 5-day normal. Production does not do this: alerts come from the surge model, and early warnings from how long the stock will last (`engine/recommender/transferPlanner.js`).

| Flag source | Precision | Recall | F1 | Accuracy |
| --- | --- | --- | --- | --- |
| ML forecast | 54.4% | 55.9% | 55.1% | 84.6% |
| Last hour persists | 38.8% | 59.2% | 46.9% | 77.3% |

### By category

| Category | n | MAE | Accuracy (1−WAPE) | R² |
| --- | --- | --- | --- | --- |
| beverages | 768 | 4.24 | 74.0% | 0.830 |
| snacks | 768 | 3.82 | 74.6% | 0.817 |
| essentials | 768 | 2.84 | 70.6% | 0.766 |

### Is the model's confidence meaningful?

Confidence is the model's estimated chance that the actual lands within ±20% or ±2 units of the forecast (a "hit"). It is calibrated when that matches how often forecasts actually hit: mean confidence **70.2%** vs actual hit rate **66.7%**.

Spearman correlation between confidence and error: absolute error **-0.338**, relative error **0.164**. Negative means higher confidence goes with smaller errors. Relative error is the fairer test, because absolute error grows with store volume.

| Confidence tercile | Mean confidence | Actual hit rate | MAE | WAPE |
| --- | --- | --- | --- | --- |
| Low | 54% | 54% | 4.32 | 27.5% |
| Mid | 68% | 61% | 4.68 | 25.0% |
| High | 89% | 85% | 1.90 | 29.0% |

### What the model relies on (feature importance)

| Feature | Importance |
| --- | --- |
| profileDemand | 96.1% |
| recentVsProfile | 1.9% |
| sameHourMedian | 0.3% |
| priorVelocity | 0.3% |
| weekdayVsUsual | 0.3% |
| recentVelocity | 0.2% |
| thirdHourVsProfile | 0.2% |
| sameHourLastWeek | 0.2% |
| isWeekend | 0.1% |
| festivalMultiplier | 0.1% |
| priorVsProfile | 0.1% |
| hourOfDay | 0.0% |
| dayOfWeek | 0.0% |
| categoryIndex | 0.0% |
| areaUtilizationPct | 0.0% |
| weatherMultiplier | 0.0% |
| expectedDemand | 0.0% |
