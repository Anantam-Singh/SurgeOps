"""Round 9 (tuning seeds, production setup: 14-day window, recency half-life 5 days).
The app asks for forecasts mainly for stores that are surging (transfer sizing), so surge-hour
error and bias matter as much as overall accuracy. Re-select the blend on both."""
import json, os
import numpy as np
from joblib import Parallel, delayed
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import PoissonRegressor
from common import folds, pooled, TUNE_SEEDS, FEATS, EXTRA
from models import glm_design

DAY = 24 * 3600_000
ABS = dict(loss="absolute_error", learning_rate=0.03, max_leaf_nodes=8, min_samples_leaf=20, max_iter=400)
POI = dict(loss="poisson", learning_rate=0.03, max_leaf_nodes=8, min_samples_leaf=20, max_iter=150)
SQ = dict(loss="squared_error", learning_rate=0.03, max_leaf_nodes=8, min_samples_leaf=20, max_iter=300)


class Mix:
    """Weighted blend of {abs-boosting, poisson-boosting, squared-boosting, GLM}, recency-weighted fit."""
    def __init__(self, w_abs=0, w_glm=0, w_poi=0, w_sq=0, extra=False, half=5):
        self.w = {"abs": w_abs, "glm": w_glm, "poi": w_poi, "sq": w_sq}
        self.feats = FEATS + EXTRA if extra else FEATS
        self.extra, self.half = extra, half

    def fit(self, tr):
        age = (tr.t.max() - tr.t.to_numpy(float)) / DAY
        sw = 0.5 ** (age / self.half) if self.half else None
        X, y = tr[self.feats].to_numpy(float), tr.label.to_numpy(float)
        self.m = {}
        for k, params in (("abs", ABS), ("poi", POI), ("sq", SQ)):
            if self.w[k]:
                self.m[k] = HistGradientBoostingRegressor(**params, l2_regularization=1.0, early_stopping=False, random_state=0).fit(X, y, sample_weight=sw)
        if self.w["glm"]:
            self.m["glm"] = PoissonRegressor(alpha=1e-4, max_iter=1000).fit(glm_design(tr, self.extra), y, sample_weight=sw)
        return self

    def predict(self, te):
        X = te[self.feats].to_numpy(float)
        out = 0
        for k, m in self.m.items():
            out = out + self.w[k] * (m.predict(glm_design(te, self.extra)) if k == "glm" else m.predict(X))
        return out


C = {
    "A  boost-abs 70 + GLM 30 (first pick)": dict(w_abs=.7, w_glm=.3),
    "B  boost-abs 50 + GLM 50": dict(w_abs=.5, w_glm=.5),
    "C  boost-abs 30 + GLM 70": dict(w_abs=.3, w_glm=.7),
    "D  GLM alone": dict(w_glm=1),
    "E  boost-Poisson 50 + GLM 50": dict(w_poi=.5, w_glm=.5),
    "F  boost-abs 35 + boost-Poisson 35 + GLM 30": dict(w_abs=.35, w_poi=.35, w_glm=.3),
    "G  boost-abs 40 + boost-squared 30 + GLM 30": dict(w_abs=.4, w_sq=.3, w_glm=.3),
    "H  B + lag features": dict(w_abs=.5, w_glm=.5, extra=True),
    "I  F + lag features": dict(w_abs=.35, w_poi=.35, w_glm=.3, extra=True),
    "J  E + lag features": dict(w_poi=.5, w_glm=.5, extra=True),
}


def one(name, d, lb):
    return name, d, [(te, Mix(**C[name]).fit(tr).predict(te)) for _, tr, te in folds(d, lb)]


out = {}
for label, ds in [("14-day", [f"s{s}" for s in TUNE_SEEDS]), ("30-day", ["big1", "big2", "big3"])]:
    jobs = Parallel(n_jobs=10)(delayed(one)(n, d, 14) for n in C for d in ds)
    for n in C:
        r = pooled([p for name, d, parts in jobs if name == n for p in parts])
        out[f"{label} | {n}"] = r
        print(f"{label} | {n:<45} MAE {r['mae']:.3f} acc {r['acc']:.3f} r2 {r['r2']:.3f} | surge MAE {r['surgeMae']:.2f} bias {r['surgeBias']:+.2f} | normal MAE {r['normalMae']:.2f} | EW F1 {r['ewF1']:.3f}", flush=True)
os.makedirs("results", exist_ok=True)
json.dump(out, open("results/bench9.json", "w"), indent=1, default=float)
