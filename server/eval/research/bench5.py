"""Round 5 (tuning seeds): final candidates with the longer 14-day training window, ensemble
weights, and which confidence signal actually tracks forecast error.
usage: python bench5.py '<hgb abs params json>'"""
import json, os, sys
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.ensemble import ExtraTreesRegressor
from common import folds, score, pooled, TUNE_SEEDS
from models import Sk, GLM, hgb, rf_prod, Blend
from runner import evaluate, show, Avg

P = json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}
D = [f"s{s}" for s in TUNE_SEEDS]
LB = 14  # production window under test; folds() keeps whatever history exists (6-12 days here)
H = lambda: Sk(hgb("absolute_error", **P))
et = lambda: Sk(ExtraTreesRegressor(300, min_samples_leaf=5, max_features=0.8, random_state=0, n_jobs=1))

f = {
    "v4 twin: RF 700 rows, 5 days, +40% blend": None,  # filled below with lookback 5
    "Tuned HGB absolute": H,
    "Tuned HGB absolute, 600 trees": lambda: Sk(hgb("absolute_error", **{**P, "max_iter": 600})),
    "Untuned HGB absolute (300 trees, 15 leaves)": lambda: Sk(hgb("absolute_error")),
    "Poisson GLM": lambda: GLM(),
    "Extra trees": et,
}
for w in [0.3, 0.4, 0.5, 0.6, 0.7]:
    f[f"HGB {w:.0%} + GLM {1 - w:.0%}"] = (lambda w=w: Avg([H(), GLM()], [w, 1 - w]))
f["HGB + GLM + ET (equal)"] = lambda: Avg([H(), GLM(), et()])
f["HGB 50% + GLM 30% + ET 20%"] = lambda: Avg([H(), GLM(), et()], [0.5, 0.3, 0.2])
f["HGB 45% + GLM 45% + profile 10%"] = lambda: Blend(Avg([H(), GLM()], [0.5, 0.5]), 0.1)

v4 = {"v4 twin: RF 700 rows, 5 days, +40% blend": lambda: Blend(Sk(rf_prod(), cap=700), 0.4)}
del f["v4 twin: RF 700 rows, 5 days, +40% blend"]
res = evaluate(v4, D, lookback=5)
res.update(evaluate(f, D, lookback=LB))
show(res)

# Confidence: which signal is most negatively rank-correlated with relative error?
rows = []
for d in D:
    for origin, tr, te in folds(d, LB):
        h, g = H().fit(tr), GLM().fit(tr)
        ph, pg = h.predict(te), g.predict(te)
        p = 0.5 * ph + 0.5 * pg
        y = te.label.to_numpy(float)
        rel = np.abs(np.maximum(0, np.round(p)) - y) / np.maximum(1, y)
        level = np.maximum(p, 1)
        rows.append(pd.DataFrame({
            "rel": rel,
            "agreement": 1 / (1 + np.abs(ph - pg) / level),
            "volume": 1 / (1 + 1 / np.sqrt(level)),
            "both": (1 / (1 + np.abs(ph - pg) / level)) * (1 / (1 + 1 / np.sqrt(level))),
            "surgeSignal": 1 / (1 + np.abs(np.log(te.recentVsProfile.to_numpy(float)))),
        }))
c = pd.concat(rows)
conf = {k: float(spearmanr(c[k], c.rel).statistic) for k in ["agreement", "volume", "both", "surgeSignal"]}
print("confidence vs relative error (Spearman, more negative = better):", {k: round(v, 3) for k, v in conf.items()})
os.makedirs("results", exist_ok=True)
json.dump({"models": res, "confidence": conf, "hgbParams": P}, open("results/bench5.json", "w"), indent=1, default=float)
