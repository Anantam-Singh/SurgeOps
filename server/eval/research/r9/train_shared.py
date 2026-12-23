"""Round 9, last step: teach the shared models SurgeOps ships with.

    python r9/train_shared.py <r9 folder> <year folder (r8)> <seasons folder (r7)> <rows folder (r7, v11 rows)>

Writes src/engine/ml/shared-models.json: trees in gbm.js's own format, for
    daily   a store's units of a category over a day (dailyForecast.js)
    hourly  its units over the next hour (demandEnsemble.js), median and mean
Both learn multiples of the app's own forecast, from 36 Chinese networks
(FreshRetailNet-50K, CC BY 4.0) and US baskets up to 27 August 2017 (Complete
Journey). The US autumn is left out, so scores on it are fair.
"""
import json
import sys
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

R9, YEAR, SEASONS, ROWS = sys.argv[1:5]
sys.argv = [sys.argv[0], R9, "global"]
from daily import HISTORY, PARAMS
from hourly import COLS, P
from inputs import NAMES, load, matrix, pick
from outside import daily_units, features

SPLIT = 238  # 28 August 2017
SERVER = Path(__file__).parents[3]


def export(model, columns, loss):
    """gbm.js trees; `columns[i]` is where the model's i-th input sits in the app's feature list."""
    trees = []
    for info in model.dump_model()["tree_info"]:
        nodes = []
        def add(n):
            k = len(nodes); nodes.append(None)
            if "leaf_value" in n: nodes[k] = {"value": float(f"{n['leaf_value']:.6g}")}
            else:
                assert n["decision_type"] == "<="
                left = add(n["left_child"]); right = add(n["right_child"])
                nodes[k] = {"feature": columns[n["split_feature"]], "threshold": float(f"{n['threshold']:.7g}"), "left": left, "right": right}
            return k
        add(info["tree_structure"]); trees.append(nodes)
    return {"options": {"loss": loss}, "baseline": 0, "trees": trees, "gains": []}


def balanced(b_cn, b_us):
    w = np.concatenate([b_cn / b_cn.sum(), b_us / b_us.sum()])
    return w * len(w) / w.sum()


rng = np.random.default_rng(0)
a = dict(np.load(f"{R9}/daily.npz")); Xa = np.column_stack([a[c] for c in HISTORY])
year, Xy = features(daily_units(f"{YEAR}/orders.csv.gz", 364)); before = year["t"] < SPLIT
us = [(year["y"][before], year["b"][before], Xy[before])] + [(d["y"], d["b"], X) for d, X in (features(daily_units(f"{SEASONS}/{s}.csv.gz", 21)) for s in ("spring", "summer"))]
yu, bu, Xu = (np.concatenate([u[k] for u in us]) for k in range(3))
i = rng.permutation(len(a["y"]))[:60000]
y, b = np.concatenate([a["y"][i], yu]), np.concatenate([a["b"][i], bu])
daily = lgb.train({**PARAMS, "num_leaves": 6}, lgb.Dataset(np.concatenate([Xa[i], Xu]), (y / b).clip(0, 5), weight=balanced(a["b"][i], bu)), 150)

h = load(R9); i = rng.permutation(len(h["label"]))[:150000]; h = pick(h, i)
frames = []
for s in ("spring", "summer"):
    f = pd.read_csv(f"{ROWS}/{s}.csv"); frames.append(f[(f.split == "test") | ((f.split == "train") & (f.origin == 20))])
f = pd.concat(frames); u = {c: f[c].to_numpy(float) for c in COLS + ["label"]}
base = lambda d: np.maximum(d["profileDemand"], 0.25).astype(float)
bh, bs = base(h), base(u)
X, r = np.concatenate([matrix(h, COLS), matrix(u, COLS)]), np.concatenate([h["label"] / bh, u["label"] / bs])
hourly = {name: export(lgb.train({**P, "objective": obj}, lgb.Dataset(X, r, weight=balanced(bh, bs)), 150), [NAMES.index(c) for c in COLS], loss)
          for name, obj, loss in (("median", "regression_l1", "absolute"), ("mean", "poisson", "poisson"))}

out = {"source": "eval/research/r9/train_shared.py; FreshRetailNet-50K (Dingdong-Inc, CC BY 4.0) and Complete Journey (84.51)",
       "daily": {"features": HISTORY, **export(daily, list(range(len(HISTORY))), "absolute")}, "hourly": {"features": NAMES, **hourly}}
path = SERVER / "src/engine/ml/shared-models.json"
path.write_text(json.dumps(out, separators=(",", ":")) + "\n")
print(path.name, f"{path.stat().st_size / 1024:.0f} KB; daily trees {len(daily.dump_model()['tree_info'])}")
