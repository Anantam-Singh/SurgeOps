"""Round 9, step 9: a shared next-hour model next to each network's own.

    python r9/hourly.py <r9 folder> <r7 folder with v11 rows>

The shared model never sees the season, city or weeks it is scored on.
"""
import json
import sys

import lightgbm as lgb
import numpy as np
import pandas as pd

sys.argv.insert(2, "global")
from inputs import USED, load, matrix, pick

COLS = [c for c in USED if c != "categoryIndex"]
P = dict(objective="regression_l1", learning_rate=0.06, num_leaves=12, min_data_in_leaf=300, lambda_l2=5, feature_fraction=0.8, bagging_fraction=0.7, bagging_freq=1, max_bin=127, num_threads=8, verbose=-1, seed=0)
SHARES = [0, .2, .3, .4, .5, .6, 1]

if __name__ == "__main__":
    a = load(sys.argv[1]); city = a["city"]; fold, late = np.searchsorted(np.unique(city), city) % 2, a["day"] >= 55
    local = np.full(len(city), np.nan); z = np.load(f"{sys.argv[1]}/local.npz"); local[z["i"]] = z["p"]
    us = {}
    for s in ("spring", "summer", "autumn"):
        f = pd.read_csv(f"{sys.argv[3]}/{s}.csv"); f = f[(f.split == "test") | ((f.split == "train") & (f.origin == 20))]
        us[s] = {c: f[c].to_numpy(float) for c in COLS + ["label", "production", "origin"]}; us[s]["test"] = (f.split == "test").to_numpy()
    rng = np.random.default_rng(0)
    base = lambda d: np.maximum(d["profileDemand"], .25)
    def teach(mask, seasons, loss):
        i = rng.permutation(np.flatnonzero(mask))[:150000]
        X = np.concatenate([matrix(pick(a, i), COLS)] + [matrix(us[s], COLS) for s in seasons]); y = np.concatenate([a["label"][i]] + [us[s]["label"] for s in seasons])
        b = np.concatenate([base(pick(a, i))] + [base(us[s]) for s in seasons]).astype(float); w = b.copy()
        if seasons: w[:len(i)] /= w[:len(i)].sum(); w[len(i):] /= w[len(i):].sum(); w *= len(w) / w.sum()
        m = lgb.train({**P, "objective": loss}, lgb.Dataset(X, y / b, weight=w), 150)
        return m
    def shared(mask, seasons):
        ms = [teach(mask, seasons, l) for l in ("regression_l1", "poisson")]
        return lambda d: np.maximum(0, np.mean([m.predict(matrix(d, COLS)) for m in ms], 0)) * base(d)
    def show(name, y, own, p, groups):
        print(f"\n{name}")
        first = np.abs(np.round(own) - y)
        for q in SHARES:
            e = np.abs(np.round((1 - q) * own + q * p) - y); per = pd.Series(e - first).groupby(groups).mean()
            print(f"  {q:.0%} shared  accuracy {1 - e.sum() / y.sum():.4f}  error {(e.sum() / first.sum() - 1) * 100:+.2f}%  better in {(per < 0).sum()}/{len(per)}", flush=True)
    everything = np.ones(len(city), bool)
    for s, others in (("spring", ["summer"]), ("summer", ["spring"]), ("autumn", ["spring", "summer"])):
        t = pick(us[s], us[s]["test"]); show(f"US {s}, shared model taught on China and {' and '.join(others)}", t["label"], t["production"], shared(everything, others)(t), t["origin"])
    p = np.zeros(len(city)); known = ~np.isnan(local)
    for f in (0, 1):
        for h in (False, True):
            te = known & (fold == f) & (late == h); p[te] = shared((fold != f) & (late != h), ["spring", "summer"])(pick(a, te))
    show("China, unseen cities and weeks", a["label"][known], local[known], p[known], a["net"][known])
