# SurgeOps model evaluation

Generated 2026-12-22T23:47:26.872Z · model `gbm_pair_v12` · benchmark seed 42 · 14 days × 8 stores × 3 categories

## Scorecard (synthetic benchmark with known surges)

| Component | Metric | Score | Verdict |
| --- | --- | --- | --- |
| Surge detector | Accuracy | 91.1% | fair |
| Surge detector | Precision (alerts that were real surges) | 75.4% | fair |
| Surge detector | Recall (surge hours caught) | 61.8% | fair |
| Surge detector | F1 | 68.0% | fair |
| Surge detector | ROC-AUC (significance score) | 0.857 | fair |
| Surge detector | Surge events caught (any hour) | 89.8% | fair |
| Demand forecast (ML) | Forecast accuracy (1 − WAPE) | 72.8% | fair |
| Demand forecast (ML) | Hit rate (within ±20% or ±2 units) | 67.7% | fair |
| Demand forecast (ML) | R² | 0.789 | fair |
| Demand forecast (ML) | Skill vs best naive (median5d) | +26.0% | good |
| Demand forecast (ML) | Surge early-warning F1 (next hour) | 55.1% | fair |

Verdicts are rough rules of thumb for hourly retail demand, not formal standards.

## How this was measured

- **Benchmark data:** seeded synthetic order history with Poisson noise, a daily demand curve, weekend uplift, stores from 0.5× to 8× volume, a 36-hour festival, sunny-weather beverage lifts, and injected events of **known** size. About 65% of events are real surges (+50% to +300%) and 35% are near-miss bumps (+15% to +45%) that must not be flagged.
- **Ground truth:** an hour counts as a surge when true demand is ≥ 1.5× that store's normal for that hour (the spec's "more than 50%" rule).
- **What's tested:** the production code itself: `detectSurge()` from `engine/detectors/ruleBasedDetector.js`, and the forecast model's own row builder, training window and model settings from `engine/ml/demandForecastModel.js`.
- **No leakage:** the forecaster is always scored on hours after its training cutoff.

## Surge detector (rule-based: surge ≥ +50% and z ≥ 2.5)

An alert needs demand to be at least +50% above normal **and** at least 2.5 standard deviations above it, so ordinary random variation doesn't count. "Normal" is the 5-day same-hour median, adjusted for the store's weekend-vs-weekday pattern. A rise that isn't significant in one hour can be confirmed by the last two hours together. As in production, festival and weather multipliers lower the threshold while they apply.

Scored 5,184 store × category × hour windows. The detector could give a verdict for 100.0% of them (the rest had no baseline history, which counts as "no alert").

|  | Actually surge | Actually normal |
| --- | --- | --- |
| **Alert raised** | 491 (true positive) | 160 (false alarm) |
| **No alert** | 303 (missed) | 4230 (true negative) |

| Metric | Value | Meaning |
| --- | --- | --- |
| Accuracy | 91.1% | share of all windows judged correctly (inflated by the many normal hours) |
| Precision | 75.4% | when it alerts, how often it is a real surge |
| Recall | 61.8% | share of real surge hours it alerts on |
| F1 | 68.0% | balance of precision and recall |
| Specificity | 96.4% | normal hours correctly left alone |
| Balanced accuracy | 79.1% | mean of recall and specificity |
| MCC | 0.632 | −1…1, robust to class imbalance |
| ROC-AUC (surge %) | 0.843 | how well surge % alone ranks surge hours above normal ones |
| ROC-AUC (significance score) | 0.857 | same, using the z-score |
| PR-AUC (avg precision) | 0.623 | threshold-free precision/recall quality |

### Events

| Metric | Value |
| --- | --- |
| Injected surge events | 98 |
| Caught (alert in any hour of the event) | 89.8% |
| Caught in the first hour | 79.6% |
| Mean delay to first alert | 0.16 h |
| False-alarm episodes | 115 |
| False alarms per store per day | 1.60 |
| Near-miss bumps (+15–45%) wrongly flagged | 10.7% |

### Recall by surge size

| True increase | Surge hours | Recall |
| --- | --- | --- |
| +50–100% | 325 | 34.8% |
| +100–200% | 354 | 75.7% |
| +200%+ | 115 | 95.7% |

### By store volume (normal units per hour)

| Volume | Windows | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| < 2 units/h | 692 | 76.9% | 9.6% | 17.1% | 0.51% |
| 2–8 units/h | 2102 | 73.4% | 57.0% | 64.2% | 3.64% |
| 8–25 units/h | 1721 | 76.8% | 77.1% | 76.9% | 4.26% |
| 25+ units/h | 669 | 76.4% | 88.2% | 81.9% | 5.37% |

### Threshold sweep

Same detector, different surge-% thresholds. The current setting is +50%; best F1 here is at **+60%** (F1 68.1%).

| Threshold | Accuracy | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| +20% | 90.4% | 70.9% | 63.6% | 67.1% | 4.72% |
| +30% | 90.6% | 72.3% | 63.0% | 67.3% | 4.37% |
| +40% | 90.9% | 73.9% | 62.5% | 67.7% | 3.99% |
| +50% (current) | 91.1% | 75.4% | 61.8% | 68.0% | 3.64% |
| +60% | 91.2% | 77.1% | 61.0% | 68.1% | 3.28% |
| +70% | 91.4% | 78.7% | 59.9% | 68.0% | 2.94% |
| +80% | 91.4% | 79.5% | 58.7% | 67.5% | 2.73% |
| +90% | 91.2% | 80.3% | 56.5% | 66.4% | 2.51% |
| +100% | 91.1% | 81.0% | 54.8% | 65.4% | 2.32% |
| +110% | 91.0% | 81.9% | 53.1% | 64.5% | 2.12% |
| +120% | 90.9% | 82.2% | 51.6% | 63.4% | 2.03% |
| +130% | 90.7% | 83.0% | 49.7% | 62.2% | 1.85% |
| +140% | 90.6% | 83.7% | 48.4% | 61.3% | 1.71% |
| +150% | 90.6% | 84.4% | 47.1% | 60.5% | 1.57% |

### Significance check strictness

At the +50% threshold, requiring demand to be at least N standard deviations above normal. z ≥ 0 means the percentage alone decides.

| Min z-score | Accuracy | Precision | Recall | F1 | Surge events caught |
| --- | --- | --- | --- | --- | --- |
| 0 (percentage only) | 81.3% | 43.8% | 78.5% | 56.2% | 98.0% |
| 1 | 83.9% | 48.4% | 76.1% | 59.2% | 98.0% |
| 1.5 | 87.2% | 56.4% | 71.9% | 63.2% | 96.9% |
| 2 | 89.9% | 67.0% | 67.1% | 67.0% | 92.9% |
| 2.5 (current) | 91.1% | 75.4% | 61.8% | 68.0% | 89.8% |
| 3 | 91.3% | 82.1% | 55.5% | 66.3% | 84.7% |

## Demand forecast model — synthetic benchmark

Rolling-origin backtest: 4 retrain-and-forecast rounds, each trained like production (last 14 days, recency-weighted, two boosters, averaged) and then forecasting the next 24 h it never saw. 2,304 hourly predictions in total.

| Forecaster | MAE | RMSE | WAPE | Accuracy (1−WAPE) | Hit rate ±20%/±2 | R² | Bias |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ML model (two boosters, averaged)** | 3.81 | 8.81 | 27.2% | 72.8% | 67.7% | 0.789 | -0.55 |
| Naive: same as last hour | 5.62 | 11.98 | 40.2% | 59.8% | 51.0% | 0.610 | 0.04 |
| Naive: same hour yesterday | 7.27 | 17.12 | 52.0% | 48.0% | 48.4% | 0.204 | 1.40 |
| Naive: 5-day same-hour median | 5.15 | 12.08 | 36.8% | 63.2% | 57.8% | 0.604 | -1.48 |
| *Oracle: knows the true rate (best achievable)* | 2.51 | 3.62 | 17.9% | 82.1% | 74.2% | 0.964 | 0.01 |

Mean actual demand: 13.99 units/hour. Bias > 0 means over-forecasting.

Hourly order counts are noisy, so even a perfect model has MAE ≈ 2.51 (the oracle row). The model captures **+50.8%** of the possible improvement from the best naive forecast (5.15) down to that floor.

**Skill score** (1 − MAE_model / MAE_naive; > 0 means the model beats that naive forecast): vs last hour +32.2%, vs same hour yesterday +47.6%, vs 5-day median +26.0%.

### During surges vs normal hours

| Hours | n | Model MAE | Model bias | Model accuracy | Last-hour MAE |
| --- | --- | --- | --- | --- | --- |
| Surge hours | 390 | 8.99 | -5.93 | 64.5% | 10.78 |
| Normal hours | 1914 | 2.75 | 0.55 | 76.4% | 4.56 |

Negative bias during surges means the model under-forecasts exactly when the transfer quantity matters most.

### Surge early warning (what-if)

Flag "surge next hour" when the forecast is ≥ 1.5× the 5-day normal. Production does not do this today (detection is rule-based per the spec); this measures whether the forecast could warn ahead.

| Flag source | Precision | Recall | F1 | Accuracy |
| --- | --- | --- | --- | --- |
| ML forecast | 54.4% | 55.9% | 55.1% | 84.6% |
| Last hour persists | 39.3% | 60.0% | 47.5% | 77.5% |

### By category

| Category | n | MAE | Accuracy (1−WAPE) | R² |
| --- | --- | --- | --- | --- |
| beverages | 768 | 4.69 | 73.0% | 0.771 |
| snacks | 768 | 4.12 | 73.1% | 0.785 |
| essentials | 768 | 2.62 | 71.8% | 0.831 |

### Is the model's confidence meaningful?

Confidence is the model's estimated chance that the actual lands within ±20% or ±2 units of the forecast (a "hit"). It is calibrated when that matches how often forecasts actually hit: mean confidence **71.6%** vs actual hit rate **67.7%**.

Spearman correlation between confidence and error: absolute error **-0.323**, relative error **0.143**. Negative means higher confidence goes with smaller errors. Relative error is the fairer test, because absolute error grows with store volume.

| Confidence tercile | Mean confidence | Actual hit rate | MAE | WAPE |
| --- | --- | --- | --- | --- |
| Low | 56% | 52% | 3.79 | 26.9% |
| Mid | 70% | 67% | 4.65 | 24.9% |
| High | 89% | 84% | 2.98 | 32.4% |

### What the model relies on (feature importance)

| Feature | Importance |
| --- | --- |
| profileDemand | 95.1% |
| recentVsProfile | 1.6% |
| priorVelocity | 1.0% |
| thirdHourVsProfile | 0.7% |
| priorVsProfile | 0.4% |
| recentVelocity | 0.3% |
| dayOfWeek | 0.2% |
| areaUtilizationPct | 0.2% |
| sameHourMedian | 0.2% |
| expectedDemand | 0.1% |
| sameHourLastWeek | 0.1% |
| weekdayVsUsual | 0.1% |
| hourOfDay | 0.0% |
| isWeekend | 0.0% |
| categoryIndex | 0.0% |
| weatherMultiplier | 0.0% |
| festivalMultiplier | 0.0% |
