# Forecast model research

The experiments behind the demand forecaster: round 1 chose the v5 model (`src/engine/ml/demandEnsemble.js`), round 2 (v6) fixed its inputs (`src/engine/ml/demandForecastModel.js`, `features.js`), round 3 (v7) its weekend factors (`computeRobustWeekendFactors`), round 4 (v8) what the boosters learn: each hour as a multiple of its normal level (`demandEnsemble.js`), round 5 (v9) how the calm-hour blend is set: chosen on each training run's last 48 hours (`chooseCalmBlend`), round 6 (v10) the hourly pattern all stores share (`computeHourShares`: surge hours out, with a test that measures how lumpy each category's orders are) and one more input, the hour three back vs normal (`features.js`). Every decision, rejected option and number is written up in [`docs/ML_Model_Decision_Log.pdf`](../../../docs/ML_Model_Decision_Log.pdf), which `make_decision_log.py` builds from `results/`.

The app itself needs none of this: production is plain JavaScript. The experiments use Python and scikit-learn to compare many model families quickly, on exactly the rows production builds. The JavaScript version of the winner was then checked to score the same as scikit-learn's.

## Rules the experiments followed

- **Same data as production.** `export.js` runs the production row builder (`buildTrainingRows`) and writes its rows to CSV. Nothing is re-implemented.
- **Rolling-origin backtest.** Each model is trained up to a cutoff and forecasts the next 24 hours it never saw, at 4 cutoffs per world.
- **Tune on practice worlds, report on an unseen one.** Every choice was made on synthetic seeds 1–5. Seed 42, the official `npm run eval` benchmark, was used only for the final check.
- **Real orders as a second judge (round 2).** `dbsnap.js` takes one read-only snapshot of your MongoDB orders and `dbcheck.js` scores every variant on it with the clock frozen, so variants are compared on identical data.

## Round 10: what published work suggests, and how much is left to win

**The rule.** Settings were chosen on one half of the sales and confirmed once on the other: Chinese cities of another group in other weeks, and US sales after 27 August 2017 (`r10/common.py`). A change ships only if it also wins there.

**1. Richer inputs, bigger and mixed models** (`choose.py`, 23 variants). Ideas from the [M5 competition](https://statmodeling.stat.columbia.edu/wp-content/uploads/2021/10/M5_accuracy_competition.pdf) and a [2026 study on the same Chinese data](https://www.mdpi.com/2411-5134/11/5/89): sales with the weekday taken out, short averages, medians, each shop's own weekday habits, spread, shop size. Change in error against v12; negative is better.

| | China | US shops | US chain |
|---|---|---|---|
| Choosing: v12 averaged with a richer model (the best) | −0.56% | −2.64% | 0.00% |
| **Confirming the same** | −0.16% | −0.98% | **+0.75%** |

Not confirmed, so not built in. More trees, squared or Huber loss, bagging and extra trees were no better. Most of the gain on "US shops" came from inputs that let the model recognise shops it had already seen.

**2. Correcting recent misses** (`recenter.py`, `live.js`). The same study got its real gain from correcting the forecast by how far off it had been. Done always, that cut the error on quick-delivery stores by about 3% and raised it on US shops by 1 to 1.5%. So it is now per category, and only on while it would have cut the network's error by 4% or more over the last 14 days. In the live JavaScript, with a model that never saw these days: error −0.60% on 18 Chinese networks (12 better, 4 worse, 2 the same), and it never switched on in the US autumn. **Built in.** It needs 42 days of history to work fully.

**3. How much is left?** (`ceiling.py`) Even a perfect forecast misses, because chance decides who comes in and how much they buy. Simulated with real basket sizes:

| US chain, autumn | Now | A perfect forecast, roughly |
|---|---|---|
| Whole day | 85.3% | 88.3% |
| Next hour | 51.2% | 53.6% |

So a much better score isn't possible on this kind of sales, whatever the model.

Not tested: ready-made forecasting models such as [Chronos-2](https://arxiv.org/abs/2510.15821). They need a large download, are far too heavy for a small server, and we found no published comparison with boosted trees on shop sales.

```
export PYTHONPATH=r10
python r10/build.py <r9> <r8> <r7> <r10>; python r10/choose.py <r9> <r10>; python r10/choose.py <r9> <r10> confirm "v12 + more inputs"
python r10/recenter.py <r9> <r10> choose; python r10/recenter.py <r9> <r10> confirm category,7,7 0.04; python r10/ceiling.py <r8> <r7>
python r10/export_days.py <r9> <r8> <r10>; node r10/live.js <r10>/days.json 42
```

## Rounds 8 and 9 (v12): more data, more inputs, other shops

**The data.** [FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) (Dingdong-Inc, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [paper](https://arxiv.org/abs/2505.16319)): hourly sales of 898 quick-delivery stores in 18 Chinese cities, March to July 2024, with discounts, campaigns, days off, weather and out-of-stock hours. It was the closest open match to a Blinkit-style shop we found; no open Indian order data turned up. 216 stores in 15 cities were grouped into 36 networks of six. The products are fresh food in unnamed categories. The second source is a whole year of the US baskets from round 7.

**1. Which inputs help the next hour?** Change in error; negative is better.

| Added input | Learned from a network's own two weeks | Learned from other cities, whole-day effect |
|---|---|---|
| Days off, holidays | +0.28% | +0.21% |
| Day of the month, payday | +0.73% | +0.13% |
| Weather | +0.65% | +0.37% |
| Discounts | +0.26% | +0.50% (with campaigns) |
| Campaigns | +0.16% | |
| Which store | +0.03% | |
| Days off, weather and prices together | not finished | −0.03% |

None earned a place. In the US year, discounts (−0.02% and −0.18% in the two halves), coupons, paydays and the days to an occasion made no reliable difference either. The hour, the weekday and recent sales already carry most of it.

**2. A model taught on other shops.** What does carry over is how shops behave in general. Forecasting whole days, trained on 36 Chinese networks and US sales up to 27 August 2017. "China" is cities *and* weeks the model never saw. Accuracy per store and category, one and two days ahead:

| Model | China | US autumn | US September to December |
|---|---|---|---|
| The app until now | 82.8% | 84.4% | 77.7% |
| **Boosting, absolute, smaller** (shipped) | 84.1% | 85.2% | 78.3% |
| Boosting + extra trees | 84.3% | 84.9% | 78.3% |
| Boosting, absolute (LightGBM) | 84.2% | 85.1% | 78.3% |
| Boosting (scikit-learn) | 84.1% | 84.9% | 78.4% |
| Boosting, absolute, larger | 84.0% | 84.8% | 78.3% |
| Boosting, squared (LightGBM) | 84.3% | 84.7% | 78.1% |
| Extra trees | 84.3% | 84.7% | 78.1% |
| Boosting + neural network | 84.3% | 85.0% | 77.8% |
| Random forest | 84.1% | 84.8% | 77.8% |
| Boosting, only China | 84.2% | 84.8% | 77.5% |
| Huber regression | 84.2% | 84.1% | 77.8% |
| Boosting, only US | 82.8% | 84.6% | 78.4% |
| Neural network | 84.0% | 84.5% | 76.6% |
| Ridge | 83.8% | 83.6% | 77.2% |

The small booster was picked because it is level with the best and simple enough to ship. The three columns were also used to choose it, so expect slightly less in use. Weather, discounts, days off and the day of the month were tried here too, without a reliable gain. Mixing it with the old formula was worse on all three (`mix.py`). It expects real, uneven sales: a shop selling exactly the same every day would be forecast up to 14% too high at weekends.

**3. The next hour** (`hourly.py`). A pair of boosters taught the same way, averaged half and half with the network's own: error −0.96% on China's unseen cities and weeks (33 of 36 networks better), −0.10%, −0.39% and −0.27% on US spring, summer and autumn. Built into the live JavaScript:

| | v11 | v12 |
|---|---|---|
| US autumn accuracy | 51.15% | 51.24% |
| US autumn error in busy hours | 11.96 | 11.81 |
| Generated benchmark, seeds 42, 1, 2: accuracy | 72.6, 73.1, 73.2% | 72.8, 73.4, 73.6% |
| R² | 0.780, 0.817, 0.741 | 0.789, 0.820, 0.773 |
| Forecasts within 20% or 2 units | 67.9, 66.8, 69.4% | 67.7, 66.7, 69.1% |
| Early surge warning (F1) | 57.3, 55.7, 57.5% | 55.1, 55.1, 56.2% |

The early warnings got worse on generated sales and slightly better on real ones, which counted for more. "Busy" here means at least 1.5 times normal and 5 units more, a different cut from round 7's.

**4. After a rush** (`jumps.py`, `floor.py`, `shoppers.py`). Trying the live app showed a gap: just after 24 shoppers bought 55 units at night, the next hour was forecast at 1. The trees learn multiples of normal, and at night normal is near zero. In the quick-delivery stores, 60% or more of a jump of 10 units or more in a quiet hour carried into the next one, about twice what was forecast. In US supermarkets only about 5 to 10% did, because there it is usually one big basket. So after an hour with 10 or more separate shoppers and at least 4 times normal sales, the forecast is now at least normal plus half the jump. That applied to 2 of 13,500 US forecasts. The Chinese data has no shopper counts, so there only a version by units could be tested: it cut the error in the hours it touched by about 20%. The table above includes it.

**5. Occasions** (`occasions.py`). Around nine US occasions in 2017, sales ran up to 59% over forecast in the three days before. Guessing each occasion's effect from the other eight raised accuracy near them from 73.0% to 74.2%, but helped on only 5 of the 9, and it was the best of eight variants. So the daily forecast uses these effects pulled strongly towards "no change", as a starting estimate (`data/occasion-effects.json`), and says so on screen. They come from US shops. How far they fit Diwali or a cricket match can only be learned from real orders on those days.

```
python r8/year.py ...; python r9/build.py ...          # see the top of each file
node r9/rows.js ...; python r9/inputs.py <r9> local    # inputs, each network on its own
python r9/stack.py <r9> local; python r9/stack.py <r9> correct
python r9/daily.py <r9>; python r9/outside.py <r9> <r8> <r7>; python r9/models.py <r9> <r8> <r7>; python r9/mix.py <r9> <r8> <r7>
python r9/jumps.py <r9> <rows.csv>; python r9/floor.py <r9> <rows.csv>; python r9/shoppers.py <r7> <rows.csv>
python r9/hourly.py <r9> <r7 rows>; python r9/occasions.py <r9> <r8>
python r9/train_shared.py <r9> <r8> <r7> <r7 rows>      # writes src/engine/ml/shared-models.json
```

## Round 7 (v11): real supermarket baskets

Rounds 1 to 6 judged models on generated sales. This round uses real ones (`server/data/grocery-history`), three weeks each from spring, summer and autumn 2017. For each of the last seven days of a season, a model trains on everything before midnight and forecasts that day hour by hour: about 58,000 training rows and 4,500 forecasts a season. Choices were made on spring and summer. Autumn only confirmed the final one.

**1. 28 models with v10's inputs** (`r7/bench.py`). Error is units per hour; busy hours are those well above normal.

| Model | Family | Accuracy | Error | Busy hours | Autumn accuracy | Autumn error | Autumn busy |
|---|---|---|---|---|---|---|---|
| Boosting, absolute loss, multiples | Boosting | 51.9% | 4.26 | 15.05 | 50.9% | 3.93 | 13.78 |
| LightGBM, absolute loss | Boosting | 51.8% | 4.27 | 15.13 | 50.8% | 3.94 | 13.98 |
| GLM + absolute boosting | Ensemble | 51.6% | 4.28 | 14.46 | 50.6% | 3.95 | 13.42 |
| Normal level | No learning | 51.6% | 4.28 | 15.23 | 50.7% | 3.95 | 13.90 |
| Boosting, absolute loss | Boosting | 51.6% | 4.28 | 15.26 | 50.8% | 3.94 | 14.14 |
| **v10, the live model then** | Ensemble | 51.6% | 4.29 | 14.40 | 50.8% | 3.94 | 13.24 |
| GLM + extra trees + absolute boosting | Ensemble | 51.5% | 4.30 | 14.17 | 50.6% | 3.95 | 13.04 |
| Extra trees, multiples | Bagging | 51.4% | 4.30 | 13.51 | 49.8% | 4.02 | 12.29 |
| GLM + normal level | Ensemble | 51.3% | 4.31 | 14.44 | 50.1% | 3.99 | 13.28 |
| Boosting, Poisson loss, multiples | Boosting | 51.1% | 4.33 | 13.64 | 50.1% | 4.00 | 12.48 |
| Support vector regression | Kernel | 51.1% | 4.33 | 15.06 | 49.6% | 4.04 | 13.71 |
| Boosting, Poisson loss | Boosting | 50.9% | 4.35 | 13.52 | 49.5% | 4.04 | 12.44 |
| Random forest, multiples | Bagging | 50.8% | 4.36 | 13.51 | 49.6% | 4.04 | 12.31 |
| GLM + extra trees | Ensemble | 50.7% | 4.36 | 13.61 | 49.5% | 4.04 | 12.54 |
| Extra trees | Bagging | 50.6% | 4.37 | 13.56 | 49.6% | 4.03 | 12.40 |
| Neural network | Neural | 50.5% | 4.39 | 13.61 | 48.5% | 4.12 | 12.44 |
| Boosting, squared loss | Boosting | 50.5% | 4.39 | 13.51 | 49.3% | 4.06 | 12.43 |
| LightGBM, Poisson loss | Boosting | 50.3% | 4.40 | 13.66 | 49.4% | 4.05 | 12.56 |
| Random forest | Bagging | 50.2% | 4.41 | 13.58 | 49.2% | 4.07 | 12.49 |
| Ridge regression | Linear | 50.1% | 4.42 | 13.76 | 48.9% | 4.09 | 12.56 |
| Classic gradient boosting | Boosting | 50.0% | 4.43 | 13.59 | 48.8% | 4.10 | 12.54 |
| Poisson GLM | Linear | 50.0% | 4.43 | 13.64 | 48.8% | 4.10 | 12.66 |
| k-nearest neighbours | Neighbours | 49.2% | 4.50 | 14.10 | 47.4% | 4.21 | 12.90 |
| Neural network, multiples | Neural | 48.7% | 4.54 | 13.81 | 47.9% | 4.17 | 12.60 |
| Decision tree | Tree | 47.3% | 4.67 | 13.70 | 46.2% | 4.31 | 12.83 |
| 5-day same-hour median | No learning | 44.7% | 4.90 | 14.79 | 43.0% | 4.56 | 13.41 |
| Same hour last week | No learning | 36.4% | 5.63 | 13.86 | 35.5% | 5.16 | 11.96 |
| Last hour | No learning | 31.7% | 6.05 | 13.81 | 30.4% | 5.57 | 12.79 |

The good models are within 2% of each other. Those that forecast the median have the lowest error but fall short in busy hours; those that forecast the mean are the other way round. None is clearly better than v10.

**2. New inputs** (`r7/inputs.py`). This weekday against other days, and the same time last week, helped every model. How the whole store or the whole chain was doing in the last hours did not. The weekday inputs work as well from one store's own history as from all stores'.

**3. Averaging the two boosters** (`r7/blend.py`), at all hours, beat v10's more complicated mix. Built into the live JavaScript and scored there:

| | Spring and summer | | | Autumn | | |
|---|---|---|---|---|---|---|
| | Accuracy | Error | Busy hours | Accuracy | Error | Busy hours |
| v10 | 51.6% | 4.286 | 14.40 | 50.8% | 3.937 | 13.24 |
| **v11** | **52.0%** | **4.248** | **14.24** | **51.2%** | **3.911** | **12.95** |

v11 had the lower error on 13 of 14 days, then on 6 of 7 in autumn. The gain is small, about 1%: an hour in one store is mostly chance. Real sales are also much harder than the generated ones, where v10 scored 73.0% and v11 scores 72.6%, so v11 gives up a little there.

Not counted in v11's favour: the share of forecasts within 20% or 2 units went from 58.3% to 57.7% in autumn, and from 55.5% to 55.9% in spring and summer.

```bash
# The dataset files: see server/data/grocery-history/README.md. <dir> is any folder outside the repository.
python ../../data/grocery-history/build_history.py products.rda transactions.rds 2017-02-27 <dir>/spring.csv.gz
python ../../data/grocery-history/build_history.py products.rda transactions.rds 2017-05-29 <dir>/summer.csv.gz
cp ../../data/grocery-history/orders.csv.gz <dir>/autumn.csv.gz
node r7/rows.js <dir>/spring.csv.gz <dir>/spring.csv     # and summer, autumn; the live model's forecasts go in with the rows
python r7/bench.py <dir>; python r7/inputs.py <dir>; python r7/blend.py <dir>; python r7/blend.py <dir> autumn
```

The tables above used v10's rows. To rebuild those, or to run the scripts of rounds 1 to 6 that need the Poisson GLM or `chooseCalmBlend`, check out commit `6ff303d`.

## Reproduce

Requirements: Node 18+, and Python 3.10+ with `numpy pandas scipy scikit-learn joblib matplotlib reportlab`.

```bash
cd server/eval/research
# 1. Export datasets (data/ is git-ignored, ~40 MB)
for s in 1 2 3 4 5 42; do node export.js ../.. data/s$s.csv synth $s 14 7,9,11,13 12; done
for s in 1 2 3; do node export.js ../.. data/big$s.csv synth $s 30 22,24,26,28 21; done
node export.js ../.. data/db.csv db          # your MongoDB orders, read-only

# 2. Experiments (each writes results/*.json)
python bench1.py     # 18 model families side by side
python bench2.py     # richer features, median forecasts, ensembles
python bench3.py     # learning curves: days of history, number of rows
python bench4.py absolute_error && python bench4.py offset_poisson   # over/under-fitting curves
python bench5.py '{"learning_rate":0.03,"max_leaf_nodes":8,"min_samples_leaf":20,"max_iter":400}'
python bench6.py     # synthetic data added to real history?
python bench7.py     # training window, confidence calibration
python bench8.py     # recency weighting
python bench9.py     # blend re-selected on surge hours
python bench10.py    # which lag features earn their keep
python bench11.py    # dispersion estimators (Python reference)
python bench12.py    # surge-aware switch

# 3. JavaScript checks
node jsbench.js ../.. '{"loss":"absolute","learningRate":0.05,"maxIter":300,"maxLeafNodes":15,"minSamplesLeaf":20,"l2":1}'
node jsbench.js ../.. '{"model":"glm"}'
node calib-js.js ../..                       # confidence calibration in the real JS pipeline
npm i --no-save ml-random-forest && node compare-db.js ../..   # v4 vs v5 on your orders (read-only)
node smoke-prod.js ../..                     # production training + a live forecast (read-only)

# 4. Round 2 (v6): where the error is, and the fixes
# bench1-12 above ran on v5's rows; export.js now writes v6's rows plus truth columns
# (true normal, event and festival per hour) and candidate inputs.
for s in 1 2 3 4 5 42; do node export.js ../.. data/s$s.csv synth $s 14 7,9,11,13 14; done
python decompose.py s1,s2,s3,s4,s5           # error vs the oracles, by kind of hour and store size
python upper.py s1,s2,s3,s4,s5 14 s14        # upper bounds (perfect normal level) and quick input tests
./variants.sh E '{}' s1 s2 s3 s4 s5 && python evalv.py E s1,s2,s3,s4,s5   # one estimator variant (see variants.sh)
python tune_e.py E s1,s2,s3,s4,s5            # surge switch and blend weights
python tune_gbm.py E s1,s2,s3,s4,s5          # boosting settings on the new inputs
node dbsnap.js ../.. && node dbcheck.js ../.. v6   # your orders: read-only snapshot, then score

# 4b. Round 3 (v7): weekend factors
node weekend_factor_error.js                 # each estimator's error vs the true lift (weekend_estimators.js)
for m in current robust robust+hier+all oracle; do ./wvariants.sh Wsame_$m $m 0 0 s1 s2 s3 s4 s5; ./wvariants.sh Wvar_$m $m 0.15 0.05 s1 s2 s3 s4 s5; done
for n in dv/W*; do python evalw.py ${n#dv/} s1,s2,s3,s4,s5; done   # forecast accuracy per estimator
(cd ../.. && npm run eval -- --weekend-spread=0.15)                  # official benchmark with stores whose weekend lifts differ
for s in 1 2 3 42; do node detector_weekend.js $s; done; for s in 1 2 3; do node detector_weekend.js $s 0.15; done   # surge detector, both factors
node detector_weekend_db.js                  # detector verdicts on your orders with both factors (needs dbsnap.json)

# 4c. Round 4 (v8): fair ceiling, other models, multiples of normal (r4/; rows from round 3's Wsame_robust / Wvar_robust exports)
node r4/dbrows.js                            # your orders' hold-out rows for the lab twin -> dv/DB/db.csv (needs dbsnap.json)
python r4/round4_summary.py                  # v7 vs v8 by kind of hour, against the fair ceiling (also r4/ceiling.py)
LAB_DATA=dv/Wsame_robust python r4/ratio.py; LAB_DATA=dv/Wvar_robust python r4/ratio.py   # which boosters learn multiples
python r4/dbsplit.py                         # the same on your orders
python r4/alt.py                             # random forest, extra trees, neural net, no-learning baselines (same rows)
python r4/surge.py                           # median / quantile / surge-rows-only surge boosters (D39)
python r4/blend.py && python r4/blend2.py    # calm hours from the plain normal level (D40)
python r4/feat.py; python r4/settings.py; python r4/tune4.py   # extra inputs, re-tuning (D42, D43)
node dbcheck.js ../.. v8_final               # live JavaScript on your orders (results/v8/db_v8_*; the blend variants used a temporary switch, since removed)
for s in 1 2 3 42; do (cd ../.. && node eval/run.js --seed=$s --out=<dir>); done   # official benchmark per world (and --weekend-spread=0.15 for seeds 1-3) -> results/v8/official_v7_vs_v8.json

# 4d. Round 5 (v9): bagging and a blend chosen on the latest hours (r5/, same lab data as round 4)
python r5/bag.py                             # average of several boosters on row subsamples (D45)
LAB_DATA=dv/Wsame_robust python r5/stack.py; LAB_DATA=dv/Wvar_robust python r5/stack.py   # calm-hour blend chosen on the last 24/48/72 h (D46-D49)
node r5/db_blend_js.js                       # the blend the live JavaScript picks on your orders
node dbcheck.js ../.. v9_final               # live JavaScript on your orders -> results/v9/db_v9_final.json; official runs as above -> results/v9/official_v8_vs_v9.json

# 4e. Round 6 (v10): where v9 loses, your orders taken apart, a cleaner hourly pattern, the hour three back (r6/)
LAB_DATA=dv/Wsame_robust python r6/cache.py Wsame_robust   # v9's parts on validation and test hours -> dv/r6/<name>.pkl (same for Wvar_robust; python r6/cache.py DB)
python r6/gap.py Wsame_robust                # gap to the fair ceiling by kind of hour -> results/v10/gap_*.json
python r6/post.py Wsame_robust Wvar_robust DB DB_aligned; python r6/surge_scale.py   # ideas applied after the models (D51-D53)
node r6/dbrows_aligned.js ../.. dv/DB_aligned/db.csv 1796852712850 && python r6/aligned_oracle.py && python r6/cache.py DB_aligned   # demo stores on the generator's own hours (D50)
python r6/demo_oracle.py; python r6/db_anatomy.py   # the generator's settings as a forecast; what the your-orders check is made of -> results/v10/db_anatomy.json
r6/variants.sh <tag> <passes> <z> <est|poisson>     # cleaned-pattern rows (D54) for all four data sets; the SURGEOPS_SHARE_* switches it set were temporary and are gone, so it now exports v10's rows
# cache each variant as above (LAB_DATA=dv/Wsame_<tag> ...; python r6/cache.py DB_<tag> / DBal_<tag>; FEATS_EXTRA=thirdHourVsProfile for the v10 rows), then:
python r6/summarize.py lab                   # -> results/v10/pattern.json, lab_v9_vs_v10.json
LAB_DATA=dv/Wsame_p2z35est DB_TAG=p2z35est python r6/runlen.py   # run length and the hour three back as booster inputs (D55, D56), same for Wvar
node r6/dbcheck2.js ../.. <label> [aligned]  # live JavaScript on your orders, as before or aligned -> results/v10/db_<label>.json
python r6/summarize.py official <v9 runs> <v10 runs> v10 official_v9_vs_v10   # official runs as above (each change alone: official_v9_vs_v10a, _v10b)

# 5. The PDF
python make_decision_log.py                  # -> docs/ML_Model_Decision_Log.pdf
```

`compare-db.js`, `dbsnap.js`, `export.js db` and `smoke-prod.js` read `MONGO_URI` from `server/.env` and only ever read. `dbsnap.json` (the snapshot) is git-ignored: keep it local.
