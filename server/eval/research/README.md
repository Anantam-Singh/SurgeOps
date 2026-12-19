# Forecast model research

The experiments behind the demand forecaster: round 1 chose the v5 model (`src/engine/ml/demandEnsemble.js`), round 2 (v6) fixed its inputs (`src/engine/ml/demandForecastModel.js`, `features.js`), round 3 (v7) its weekend factors (`computeRobustWeekendFactors`), round 4 (v8) what the boosters learn: each hour as a multiple of its normal level (`demandEnsemble.js`), round 5 (v9) how the calm-hour blend is set: chosen on each training run's last 48 hours (`chooseCalmBlend`), round 6 (v10) the hourly pattern all stores share (`computeHourShares`: surge hours out, with a test that measures how lumpy each category's orders are) and one more input, the hour three back vs normal (`features.js`). Every decision, rejected option and number is written up in [`docs/ML_Model_Decision_Log.pdf`](../../../docs/ML_Model_Decision_Log.pdf), which `make_decision_log.py` builds from `results/`.

The app itself needs none of this: production is plain JavaScript. The experiments use Python and scikit-learn to compare many model families quickly, on exactly the rows production builds. The JavaScript version of the winner was then checked to score the same as scikit-learn's.

## Rules the experiments followed

- **Same data as production.** `export.js` runs the production row builder (`buildTrainingRows`) and writes its rows to CSV. Nothing is re-implemented.
- **Rolling-origin backtest.** Each model is trained up to a cutoff and forecasts the next 24 hours it never saw, at 4 cutoffs per world.
- **Tune on practice worlds, report on an unseen one.** Every choice was made on synthetic seeds 1–5. Seed 42, the official `npm run eval` benchmark, was used only for the final check.
- **Real orders as a second judge (round 2).** `dbsnap.js` takes one read-only snapshot of your MongoDB orders and `dbcheck.js` scores every variant on it with the clock frozen, so variants are compared on identical data.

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
