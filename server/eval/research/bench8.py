"""Round 8: a long window with recency weighting. Older rows still teach the model, but count
less (weight halves every H days), so it gets more data without drowning recent behaviour."""
import json, os
import numpy as np
from common import folds, pooled, TUNE_SEEDS, FEATS
from models import hgb, glm_design
from sklearn.linear_model import PoissonRegressor

P = {"learning_rate": 0.03, "max_leaf_nodes": 8, "min_samples_leaf": 20, "max_iter": 400}
DAY = 24 * 3600_000


class WeightedEnsemble:
    def __init__(self, half_life):
        self.h, self.g, self.half = hgb("absolute_error", **P), PoissonRegressor(alpha=1e-4, max_iter=1000), half_life

    def fit(self, tr):
        age = (tr.t.max() - tr.t.to_numpy(float)) / DAY
        w = 0.5 ** (age / self.half) if self.half else np.ones(len(tr))
        self.h.fit(tr[FEATS].to_numpy(float), tr.label.to_numpy(float), sample_weight=w)
        self.g.fit(glm_design(tr), tr.label.to_numpy(float), sample_weight=w)
        return self

    def predict(self, te):
        return 0.7 * self.h.predict(te[FEATS].to_numpy(float)) + 0.3 * self.g.predict(glm_design(te))


out = {}
from joblib import Parallel, delayed


def one(d, lb, half):
    return [(te, WeightedEnsemble(half).fit(tr).predict(te)) for _, tr, te in folds(d, lb)]


for label, ds in [("14-day worlds", [f"s{s}" for s in TUNE_SEEDS]), ("30-day worlds", ["big1", "big2", "big3"])]:
    configs = [(5, None), (14, None), (14, 3), (14, 5), (14, 7), (21, 5)]
    res = Parallel(n_jobs=10)(delayed(one)(d, lb, h) for lb, h in configs for d in ds)
    for i, (lb, h) in enumerate(configs):
        parts = [p for r in res[i * len(ds):(i + 1) * len(ds)] for p in r]
        r = pooled(parts)
        key = f"{label} | {lb} days | {'no weighting' if not h else f'half-life {h} days'}"
        out[key] = r
        print(f"{key:<50} MAE {r['mae']:.3f} acc {r['acc']:.3f}", flush=True)
os.makedirs("results", exist_ok=True)
json.dump(out, open("results/bench8.json", "w"), indent=1, default=float)
