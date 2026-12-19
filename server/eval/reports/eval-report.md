# SurgeOps model evaluation

Generated 2026-12-10T20:54:08.144Z · model `gbm_glm_v10` · benchmark seed 42 · 14 days × 8 stores × 3 categories

## Scorecard (synthetic benchmark with known surges)

| Component | Metric | Score | Verdict |
| --- | --- | --- | --- |
| Surge detector | Accuracy | 90.6% | fair |
| Surge detector | Precision (alerts that were real surges) | 71.8% | fair |
| Surge detector | Recall (surge hours caught) | 63.6% | fair |
| Surge detector | F1 | 67.5% | fair |
| Surge detector | ROC-AUC (significance score) | 0.857 | fair |
| Surge detector | Surge events caught (any hour) | 89.8% | fair |
| Demand forecast (ML) | Forecast accuracy (1 − WAPE) | 73.0% | fair |
| Demand forecast (ML) | Hit rate (within ±20% or ±2 units) | 68.1% | fair |
| Demand forecast (ML) | R² | 0.779 | fair |
| Demand forecast (ML) | Skill vs best naive (median5d) | +26.6% | good |
| Demand forecast (ML) | Surge early-warning F1 (next hour) | 55.7% | fair |

Verdicts are rough rules of thumb for hourly retail demand, not formal standards.

## How this was measured

- **Benchmark data:** seeded synthetic order history with Poisson noise, a daily demand curve, weekend uplift, stores from 0.5× to 8× volume, a 36-hour festival, sunny-weather beverage lifts, and injected events of **known** size. About 65% of events are real surges (+50% to +300%) and 35% are near-miss bumps (+15% to +45%) that must not be flagged.
- **Ground truth:** an hour counts as a surge when true demand is ≥ 1.5× that store's normal for that hour (the spec's "more than 50%" rule).
- **What's tested:** the production code itself: `detectSurge()` from `engine/detectors/ruleBasedDetector.js`, and the forecast model's own row builder, training window and model settings from `engine/ml/demandForecastModel.js`.
- **No leakage:** the forecaster is always scored on hours after its training cutoff.

## Surge detector (rule-based: surge ≥ +50% and z ≥ 2.5)

An alert needs demand to be at least +50% above normal **and** at least 2.5 standard deviations above it, so ordinary random variation doesn't count. "Normal" is the 5-day same-hour median, adjusted for the store's weekend-vs-weekday pattern. A rise that isn't significant in one hour can be confirmed by the last two hours together. As in production, festival and weather multipliers lower the threshold while they apply.

Scored 5,184 store × category × hour windows. The detector could give a verdict for 96.3% of them (the rest had no baseline history, which counts as "no alert").

|  | Actually surge | Actually normal |
| --- | --- | --- |
| **Alert raised** | 505 (true positive) | 198 (false alarm) |
| **No alert** | 289 (missed) | 4192 (true negative) |

| Metric | Value | Meaning |
| --- | --- | --- |
| Accuracy | 90.6% | share of all windows judged correctly (inflated by the many normal hours) |
| Precision | 71.8% | when it alerts, how often it is a real surge |
| Recall | 63.6% | share of real surge hours it alerts on |
| F1 | 67.5% | balance of precision and recall |
| Specificity | 95.5% | normal hours correctly left alone |
| Balanced accuracy | 79.5% | mean of recall and specificity |
| MCC | 0.622 | −1…1, robust to class imbalance |
| ROC-AUC (surge %) | 0.840 | how well surge % alone ranks surge hours above normal ones |
| ROC-AUC (significance score) | 0.857 | same, using the z-score |
| PR-AUC (avg precision) | 0.565 | threshold-free precision/recall quality |

### Events

| Metric | Value |
| --- | --- |
| Injected surge events | 98 |
| Caught (alert in any hour of the event) | 89.8% |
| Caught in the first hour | 79.6% |
| Mean delay to first alert | 0.16 h |
| False-alarm episodes | 149 |
| False alarms per store per day | 2.07 |
| Near-miss bumps (+15–45%) wrongly flagged | 11.9% |

### Recall by surge size

| True increase | Surge hours | Recall |
| --- | --- | --- |
| +50–100% | 325 | 36.0% |
| +100–200% | 354 | 78.5% |
| +200%+ | 115 | 95.7% |

### By store volume (normal units per hour)

| Volume | Windows | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| < 2 units/h | 692 | 53.3% | 23.1% | 32.2% | 3.57% |
| 2–8 units/h | 2102 | 67.8% | 57.0% | 61.9% | 4.75% |
| 8–25 units/h | 1721 | 76.8% | 77.1% | 76.9% | 4.26% |
| 25+ units/h | 669 | 76.4% | 88.2% | 81.9% | 5.37% |

### Threshold sweep

Same detector, different surge-% thresholds. The current setting is +50%; best F1 here is at **+60%** (F1 67.7%).

| Threshold | Accuracy | Precision | Recall | F1 | False-alarm rate |
| --- | --- | --- | --- | --- | --- |
| +20% | 89.9% | 67.8% | 65.4% | 66.6% | 5.60% |
| +30% | 90.1% | 69.0% | 64.7% | 66.8% | 5.26% |
| +40% | 90.4% | 70.5% | 64.2% | 67.2% | 4.85% |
| +50% (current) | 90.6% | 71.8% | 63.6% | 67.5% | 4.51% |
| +60% | 90.8% | 73.4% | 62.8% | 67.7% | 4.12% |
| +70% | 91.0% | 74.7% | 61.8% | 67.7% | 3.78% |
| +80% | 91.0% | 75.5% | 60.6% | 67.2% | 3.55% |
| +90% | 90.8% | 76.2% | 58.4% | 66.1% | 3.30% |
| +100% | 90.7% | 76.7% | 56.7% | 65.2% | 3.12% |
| +110% | 90.7% | 77.6% | 55.0% | 64.4% | 2.87% |
| +120% | 90.5% | 77.8% | 53.5% | 63.4% | 2.76% |
| +130% | 90.4% | 78.4% | 51.5% | 62.2% | 2.57% |
| +140% | 90.3% | 78.8% | 50.1% | 61.3% | 2.44% |
| +150% | 90.2% | 79.3% | 48.9% | 60.5% | 2.30% |

### Significance check strictness

At the +50% threshold, requiring demand to be at least N standard deviations above normal. z ≥ 0 means the percentage alone decides.

| Min z-score | Accuracy | Precision | Recall | F1 | Surge events caught |
| --- | --- | --- | --- | --- | --- |
| 0 (percentage only) | 80.2% | 42.3% | 79.8% | 55.3% | 98.0% |
| 1 | 83.1% | 46.9% | 78.0% | 58.6% | 98.0% |
| 1.5 | 86.1% | 53.4% | 73.9% | 62.0% | 96.9% |
| 2 | 89.3% | 64.1% | 68.6% | 66.3% | 92.9% |
| 2.5 (current) | 90.6% | 71.8% | 63.6% | 67.5% | 89.8% |
| 3 | 91.3% | 80.2% | 57.7% | 67.1% | 84.7% |

## Demand forecast model — synthetic benchmark

Rolling-origin backtest: 4 retrain-and-forecast rounds, each trained like production (last 14 days, recency-weighted, boosting + GLM ensemble) and then forecasting the next 24 h it never saw. 2,304 hourly predictions in total.

| Forecaster | MAE | RMSE | WAPE | Accuracy (1−WAPE) | Hit rate ±20%/±2 | R² | Bias |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ML model (boosting + GLM ensemble)** | 3.78 | 9.02 | 27.0% | 73.0% | 68.1% | 0.779 | -0.65 |
| Naive: same as last hour | 5.62 | 11.98 | 40.2% | 59.8% | 51.0% | 0.610 | 0.04 |
| Naive: same hour yesterday | 7.27 | 17.12 | 52.0% | 48.0% | 48.4% | 0.204 | 1.40 |
| Naive: 5-day same-hour median | 5.15 | 12.08 | 36.8% | 63.2% | 57.8% | 0.604 | -1.48 |
| *Oracle: knows the true rate (best achievable)* | 2.51 | 3.62 | 17.9% | 82.1% | 74.2% | 0.964 | 0.01 |

Mean actual demand: 13.99 units/hour. Bias > 0 means over-forecasting.

Hourly order counts are noisy, so even a perfect model has MAE ≈ 2.51 (the oracle row). The model captures **+51.8%** of the possible improvement from the best naive forecast (5.15) down to that floor.

**Skill score** (1 − MAE_model / MAE_naive; > 0 means the model beats that naive forecast): vs last hour +32.7%, vs same hour yesterday +48.0%, vs 5-day median +26.6%.

### During surges vs normal hours

| Hours | n | Model MAE | Model bias | Model accuracy | Last-hour MAE |
| --- | --- | --- | --- | --- | --- |
| Surge hours | 390 | 8.97 | -5.33 | 64.6% | 10.78 |
| Normal hours | 1914 | 2.72 | 0.31 | 76.7% | 4.56 |

Negative bias during surges means the model under-forecasts exactly when the transfer quantity matters most.

### Surge early warning (what-if)

Flag "surge next hour" when the forecast is ≥ 1.5× the 5-day normal. Production does not do this today (detection is rule-based per the spec); this measures whether the forecast could warn ahead.

| Flag source | Precision | Recall | F1 | Accuracy |
| --- | --- | --- | --- | --- |
| ML forecast | 55.3% | 56.2% | 55.7% | 84.9% |
| Last hour persists | 39.3% | 60.0% | 47.5% | 77.5% |

### By category

| Category | n | MAE | Accuracy (1−WAPE) | R² |
| --- | --- | --- | --- | --- |
| beverages | 768 | 4.57 | 73.7% | 0.767 |
| snacks | 768 | 4.15 | 72.9% | 0.761 |
| essentials | 768 | 2.61 | 71.9% | 0.830 |

### Is the model's confidence meaningful?

Confidence is the model's estimated chance that the actual lands within ±20% or ±2 units of the forecast (a "hit"). It is calibrated when that matches how often forecasts actually hit: mean confidence **71.8%** vs actual hit rate **68.1%**.

Spearman correlation between confidence and error: absolute error **-0.312**, relative error **0.142**. Negative means higher confidence goes with smaller errors. Relative error is the fairer test, because absolute error grows with store volume.

| Confidence tercile | Mean confidence | Actual hit rate | MAE | WAPE |
| --- | --- | --- | --- | --- |
| Low | 56% | 55% | 3.70 | 26.0% |
| Mid | 70% | 65% | 4.53 | 25.1% |
| High | 89% | 85% | 3.11 | 32.0% |

### What the model relies on (feature importance)

| Feature | Importance |
| --- | --- |
| profileDemand | 91.4% |
| recentVsProfile | 3.7% |
| thirdHourVsProfile | 1.5% |
| recentVelocity | 0.7% |
| priorVelocity | 0.6% |
| sameHourMedian | 0.5% |
| hourOfDay | 0.3% |
| areaUtilizationPct | 0.3% |
| priorVsProfile | 0.3% |
| categoryIndex | 0.2% |
| festivalMultiplier | 0.2% |
| dayOfWeek | 0.1% |
| expectedDemand | 0.1% |
| isWeekend | 0.0% |
| weatherMultiplier | 0.0% |
