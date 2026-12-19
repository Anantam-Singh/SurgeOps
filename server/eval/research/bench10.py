"""Round 10: which lag features earn their keep (ablation), and the blend weight with them."""
import json, os
import numpy as np
from joblib import Parallel, delayed
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import PoissonRegressor
from common import folds, pooled, TUNE_SEEDS, FEATS
from models import glm_design

DAY = 24 * 3600_000
ABS = dict(loss="absolute_error", learning_rate=0.03, max_leaf_nodes=8, min_samples_leaf=20, max_iter=400)
GLM_EXTRA_COLS = {"ratio2": lambda d: np.log(d.ratio2), "otherCatRatio1": lambda d: np.log(d.otherCatRatio1),
                  "lag2": lambda d: np.log1p(d.lag2), "lag3": lambda d: np.log1p(d.lag3), "lag24": lambda d: np.log1p(d.lag24)}


class Mix:
    def __init__(self, extra, w_abs=0.5):
        self.extra, self.w = extra, w_abs
    def design(self, d):
        base = glm_design(d)
        return np.column_stack([base] + [GLM_EXTRA_COLS[e](d).to_numpy(float) for e in self.extra]) if self.extra else base
    def fit(self, tr):
        sw = 0.5 ** ((tr.t.max() - tr.t.to_numpy(float)) / DAY / 5)
        self.f = FEATS + list(self.extra)
        self.h = HistGradientBoostingRegressor(**ABS, l2_regularization=1.0, early_stopping=False, random_state=0).fit(tr[self.f].to_numpy(float), tr.label, sample_weight=sw)
        self.g = PoissonRegressor(alpha=1e-4, max_iter=1000).fit(self.design(tr), tr.label, sample_weight=sw)
        return self
    def predict(self, te):
        return self.w * self.h.predict(te[self.f].to_numpy(float)) + (1 - self.w) * self.g.predict(self.design(te))


C = {
    "no lag features (B)": ((), .5),
    "+ lag2": (("lag2",), .5),
    "+ lag2, ratio2": (("lag2", "ratio2"), .5),
    "+ lag2, lag3, ratio2": (("lag2", "lag3", "ratio2"), .5),
    "+ lag2, ratio2, lag24": (("lag2", "ratio2", "lag24"), .5),
    "+ lag2, ratio2, otherCatRatio1": (("lag2", "ratio2", "otherCatRatio1"), .5),
    "+ all five (H)": (("lag2", "lag3", "lag24", "ratio2", "otherCatRatio1"), .5),
    "+ lag2, ratio2 @ 60/40": (("lag2", "ratio2"), .6),
    "+ lag2, ratio2 @ 40/60": (("lag2", "ratio2"), .4),
}


def one(name, d):
    ex, w = C[name]
    return name, [(te, Mix(ex, w).fit(tr).predict(te)) for _, tr, te in folds(d, 14)]


jobs = Parallel(n_jobs=10)(delayed(one)(n, f"s{s}") for n in C for s in TUNE_SEEDS)
out = {}
for n in C:
    r = pooled([p for name, parts in jobs if name == n for p in parts])
    out[n] = r
    print(f"{n:<36} MAE {r['mae']:.3f} acc {r['acc']:.3f} r2 {r['r2']:.3f} | surge MAE {r['surgeMae']:.2f} bias {r['surgeBias']:+.2f} | normal {r['normalMae']:.2f} | EW F1 {r['ewF1']:.3f}", flush=True)
json.dump(out, open("results/bench10.json", "w"), indent=1, default=float)
