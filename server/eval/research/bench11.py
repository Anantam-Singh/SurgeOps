"""Round 11: calibration of the confidence number in the production setup (14-day recency-
weighted window, final blend). How should the extra spread (dispersion) be estimated?"""
import json
import numpy as np, pandas as pd
from joblib import Parallel, delayed
from final_model import p_within, tol, Mix

from common import folds, load, TUNE_SEEDS

DAY = 24 * 3600_000


def one(d):
    start = load(d).t.min()
    rows = []
    for _, tr, te in folds(d, 14):
        m = Mix(("lag2", "ratio2"), 0.5).fit(tr)
        mu_tr, y_tr = np.maximum(m.predict(tr), 0.5), tr.label.to_numpy(float)
        terms = ((y_tr - mu_tr) ** 2 - mu_tr) / mu_tr ** 2
        w = 0.5 ** ((tr.t.max() - tr.t.to_numpy(float)) / DAY / 5)
        full = (tr.t.to_numpy(float) >= start + 5 * DAY)
        phis = {"unweighted": terms.mean(), "recency-weighted": (w * terms).sum() / w.sum(),
                "complete-history rows": terms[full].mean() if full.any() else terms.mean(),
                "pooled (sum ratio)": ((y_tr - mu_tr) ** 2 - mu_tr).sum() / (mu_tr ** 2).sum(),
                "pooled, recency-weighted": (w * ((y_tr - mu_tr) ** 2 - mu_tr)).sum() / (w * mu_tr ** 2).sum()}
        p = np.maximum(m.predict(te), 0)
        f = np.round(p); y = te.label.to_numpy(float)
        rec = {"hit": np.abs(f - y) <= tol(f)}
        for k, phi in phis.items():
            rec[k] = p_within(p, max(0, phi))
        rows.append(pd.DataFrame(rec))
    return pd.concat(rows)


c = pd.concat(Parallel(n_jobs=5)(delayed(one)(f"s{s}") for s in TUNE_SEEDS))
out = {}
for k in ["unweighted", "recency-weighted", "complete-history rows", "pooled (sum ratio)", "pooled, recency-weighted"]:
    q = pd.qcut(c[k], 3, labels=["low", "mid", "high"])
    g = c.groupby(q, observed=True).agg(pred=(k, "mean"), actual=("hit", "mean"))
    out[k] = {"mean": float(c[k].mean()), "hit": float(c.hit.mean()), "brier": float(((c[k] - c.hit) ** 2).mean()), "terciles": g.round(3).to_dict()}
    print(f"{k:<24} mean conf {c[k].mean():.3f} vs hit {c.hit.mean():.3f} | Brier {out[k]['brier']:.4f} | terciles pred {g.pred.round(2).tolist()} actual {g.actual.round(2).tolist()}")
json.dump(out, open("results/bench11.json", "w"), indent=1)
