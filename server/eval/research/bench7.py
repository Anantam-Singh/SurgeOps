"""Round 7: (a) training window x history-completeness filter; (b) is the confidence number
calibrated? Confidence = chance the actual lands within the hit band (+-20% or +-2 units),
from a negative binomial around the forecast whose extra spread is fitted on training rows."""
import json, os, sys
import numpy as np
import pandas as pd
from scipy.stats import nbinom, poisson
from common import folds, load, pooled, score, TUNE_SEEDS
from models import Sk, GLM, hgb
from runner import Avg

P = {"learning_rate": 0.03, "max_leaf_nodes": 8, "min_samples_leaf": 20, "max_iter": 400}
DAY = 24 * 3600_000
ens = lambda: Avg([Sk(hgb("absolute_error", **P)), GLM()], [0.7, 0.3])


def run(datasets, lookback, complete_only):
    parts = []
    for d in datasets:
        start = load(d).t.min()
        for origin, tr, te in folds(d, lookback):
            if complete_only:
                full = tr[tr.t >= start + 5 * DAY]
                tr = full if len(full) >= 500 else tr  # new store: fall back to what exists
            m = ens().fit(tr)
            parts.append((te, m.predict(te), tr, m.predict(tr)))
    return parts


out = {"window": {}}
for label, ds in [("14-day worlds (seeds 1-5)", [f"s{s}" for s in TUNE_SEEDS]), ("30-day worlds (seeds 1-3)", ["big1", "big2", "big3"])]:
    for lb in [5, 10, 14]:
        for complete in [False, True]:
            parts = run(ds, lb, complete)
            r = pooled([(t, p) for t, p, _, _ in parts])
            key = f"{label} | {lb} days | {'complete history only' if complete else 'all rows'}"
            out["window"][key] = r
            print(f"{key:<70} MAE {r['mae']:.3f} acc {r['acc']:.3f} ewF1 {r.get('ewF1', 0):.3f}", flush=True)

# (b) Calibration of the confidence number on the 14-day worlds, 14-day window, complete history.
def tol(mu):
    return np.maximum(2, 0.2 * mu)


def p_within(mu, phi):
    """P(|Y - round(mu)| <= tolerance) for Y ~ NegBin(mean mu, var mu + phi mu^2)."""
    f = np.maximum(0, np.round(mu))
    lo, hi = np.ceil(f - tol(f)), np.floor(f + tol(f))
    mu = np.maximum(mu, 1e-6)
    if phi <= 1e-9:
        return poisson.cdf(hi, mu) - poisson.cdf(lo - 1, mu)
    n = 1 / phi
    p = n / (n + mu)
    return nbinom.cdf(hi, n, p) - nbinom.cdf(lo - 1, n, p)


rows = []
for t, p, tr, ptr in run([f"s{s}" for s in TUNE_SEEDS], 14, True):
    y_tr = tr.label.to_numpy(float)
    mu_tr = np.maximum(ptr, 0.5)
    phi = max(0.0, float(np.mean(((y_tr - mu_tr) ** 2 - mu_tr) / mu_tr ** 2)))
    y = t.label.to_numpy(float)
    f = np.maximum(0, np.round(p))
    rows.append(pd.DataFrame({"conf_pois": p_within(np.maximum(p, 0), 0), "conf_nb": p_within(np.maximum(p, 0), phi),
                              "hit": np.abs(f - y) <= tol(f), "phi": phi}))
c = pd.concat(rows)
calib = {}
for col in ["conf_pois", "conf_nb"]:
    c["bin"] = pd.qcut(c[col], 5, duplicates="drop")
    g = c.groupby("bin", observed=True).agg(predicted=(col, "mean"), actual=("hit", "mean"), n=("hit", "size"))
    calib[col] = {"mean_predicted": float(c[col].mean()), "actual_hit_rate": float(c.hit.mean()),
                  "bins": g.reset_index(drop=True).to_dict(orient="records"),
                  "brier": float(((c[col] - c.hit) ** 2).mean())}
    print(col, "mean predicted %.3f vs actual hit rate %.3f, Brier %.4f" % (calib[col]["mean_predicted"], calib[col]["actual_hit_rate"], calib[col]["brier"]))
    print(g.round(3).to_string(index=False))
print("fitted extra spread phi: median %.3f" % c.phi.median())
out["calibration"] = calib
os.makedirs("results", exist_ok=True)
json.dump(out, open("results/bench7.json", "w"), indent=1, default=float)
