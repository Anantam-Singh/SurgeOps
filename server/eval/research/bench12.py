"""Round 12: surge-aware switch. Absolute-loss boosting forecasts the median, which under-forecasts
when a surge is under way (the next hour is right-skewed: the surge may continue). When the last
hour ran well above normal, switch the boosting half to a mean (Poisson-loss) model."""
import json
import numpy as np
from joblib import Parallel, delayed
from sklearn.ensemble import HistGradientBoostingRegressor
from common import folds, pooled, TUNE_SEEDS
from final_model import Mix

POI = dict(loss="poisson", learning_rate=0.03, max_leaf_nodes=8, min_samples_leaf=20, max_iter=150)
DAY = 24 * 3600_000


class Gated(Mix):
    def __init__(self, tau):
        super().__init__(("lag2", "ratio2"), 0.5)
        self.tau = tau
    def fit(self, tr):
        super().fit(tr)
        sw = 0.5 ** ((tr.t.max() - tr.t.to_numpy(float)) / DAY / 5)
        self.p = HistGradientBoostingRegressor(**POI, l2_regularization=1.0, early_stopping=False, random_state=0).fit(tr[self.f].to_numpy(float), tr.label, sample_weight=sw)
        return self
    def predict(self, te):
        X = te[self.f].to_numpy(float)
        boost = np.where(te.recentVsProfile.to_numpy(float) >= self.tau, self.p.predict(X), self.h.predict(X)) if self.tau else self.h.predict(X)
        return 0.5 * boost + 0.5 * self.g.predict(self.design(te))


C = {"no switch (chosen)": None, "switch at last hour >= 1.3x normal": 1.3, ">= 1.5x": 1.5, ">= 2x": 2.0}


def one(name, d):
    return name, [(te, Gated(C[name]).fit(tr).predict(te)) for _, tr, te in folds(d, 14)]


jobs = Parallel(n_jobs=10)(delayed(one)(n, f"s{s}") for n in C for s in TUNE_SEEDS)
out = {}
for n in C:
    r = pooled([p for name, parts in jobs if name == n for p in parts])
    out[n] = r
    print(f"{n:<36} MAE {r['mae']:.3f} acc {r['acc']:.3f} r2 {r['r2']:.3f} | surge MAE {r['surgeMae']:.2f} bias {r['surgeBias']:+.2f} | normal {r['normalMae']:.2f} | EW F1 {r['ewF1']:.3f}", flush=True)
json.dump(out, open("results/bench12.json", "w"), indent=1, default=float)
