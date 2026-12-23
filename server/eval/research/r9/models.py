"""Round 9, step 8: model families for the daily forecast, taught on both countries.

    python r9/models.py <r9 folder> <year folder (r8)> <seasons folder (r7)>

Scored on (a) Chinese cities and weeks none of the models saw and (b) US
sales after 27 August, taught only on sales before that.
"""
import os
import sys
import time

os.environ.setdefault("OMP_NUM_THREADS", "2")
import numpy as np
from joblib import Parallel, delayed
from sklearn.ensemble import ExtraTreesRegressor, HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import HuberRegressor, Ridge
from sklearn.neural_network import MLPRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
import lightgbm as lgb
from daily import HISTORY, PARAMS
from outside import daily_units, features

SPLIT = 238  # 28 August, the first day of the autumn season


class Lgb:
    def __init__(self, rounds=250, **kw): self.p, self.n = {**PARAMS, "num_threads": 2, **kw}, rounds
    def fit(self, X, y, w): self.m = lgb.train(self.p, lgb.Dataset(X, y, weight=w), self.n); return self
    def predict(self, X): return self.m.predict(X)


class Sk:
    def __init__(self, est, weighted=True): self.e, self.weighted = est, weighted
    def fit(self, X, y, w):
        if self.weighted: self.e.fit(X, y, sample_weight=w)
        else: self.e.fit(X, y)
        return self
    def predict(self, X): return self.e.predict(X)


class Mix:
    def __init__(self, *parts): self.parts = parts
    def fit(self, X, y, w): [p.fit(X, y, w) for p in self.parts]; return self
    def predict(self, X): return np.mean([p.predict(X) for p in self.parts], 0)


logs = lambda X: np.column_stack([X[:, :1], np.log(np.clip(X[:, 1:9], 0.1, 5)), X[:, 9:]])
class Linear(Sk):
    def fit(self, X, y, w): self.e.fit(logs(X), y); return self
    def predict(self, X): return self.e.predict(logs(X))


et = lambda: Sk(ExtraTreesRegressor(150, min_samples_leaf=20, max_features=0.7, n_jobs=2, random_state=0))
mlp = lambda: Linear(make_pipeline(StandardScaler(), MLPRegressor(hidden_layer_sizes=(32, 16), alpha=0.01, early_stopping=True, max_iter=60, random_state=0)))
MODELS = {
    "Ridge": lambda: Linear(make_pipeline(StandardScaler(), Ridge(1))),
    "Huber regression": lambda: Linear(make_pipeline(StandardScaler(), HuberRegressor())),
    "Random forest": lambda: Sk(RandomForestRegressor(100, min_samples_leaf=20, max_features=0.5, n_jobs=2, random_state=0)),
    "Extra trees": et,
    "Boosting, squared (LightGBM)": lambda: Lgb(objective="l2"),
    "Boosting, absolute (LightGBM)": lambda: Lgb(),
    "Boosting, absolute, larger": lambda: Lgb(500, num_leaves=31),
    "Boosting, absolute, smaller": lambda: Lgb(150, num_leaves=6),
    "Boosting (scikit-learn)": lambda: Sk(HistGradientBoostingRegressor(loss="absolute_error", max_iter=150, learning_rate=0.06, max_leaf_nodes=12, min_samples_leaf=200, random_state=0)),
    "Neural network": mlp,
    "Boosting + extra trees": lambda: Mix(Lgb(), et()),
    "Boosting + neural network": lambda: Mix(Lgb(), mlp()),
}


if __name__ == "__main__":
    import json
    a = dict(np.load(f"{sys.argv[1]}/daily.npz")); Xa = np.column_stack([a[c] for c in HISTORY])
    city = np.array(json.loads(open(f"{sys.argv[1]}/meta.json").read())["cities"])[a["net"]]; fold, late = np.searchsorted(np.unique(city), city) % 2, a["t"] >= 55
    year, Xy = features(daily_units(f"{sys.argv[2]}/orders.csv.gz", 364))
    seasons = [features(daily_units(f"{sys.argv[3]}/{s}.csv.gz", 21)) for s in ("spring", "summer", "autumn")]
    before = year["t"] < SPLIT
    # US rows are few, so together they get as much say as the Chinese ones.
    Xu = np.concatenate([Xy[before]] + [x for _, x in seasons[:2]]); yu, bu = (np.concatenate([year[k][before]] + [s[k] for s, _ in seasons[:2]]) for k in ("y", "b"))
    rng = np.random.default_rng(0)
    def teach(m, tr, us=True, cn=True):
        i = rng.permutation(np.flatnonzero(tr))[:60000]
        X = np.concatenate(([Xa[i]] if cn else []) + ([Xu] if us else [])); y = np.concatenate(([a["y"][i]] if cn else []) + ([yu] if us else [])); b = np.concatenate(([a["b"][i]] if cn else []) + ([bu] if us else []))
        w = np.concatenate(([a["b"][i] / a["b"][i].sum()] if cn else []) + ([bu / bu.sum()] if us else []))
        return m.fit(X, (y / b).clip(0, 5), w * len(w) / w.sum())
    use = lambda m, X, b: np.clip(m.predict(X), 0.2, 4) * b
    acc = lambda p, d, m=slice(None): 1 - np.abs(np.round(p) - d["y"])[m].sum() / d["y"][m].sum()
    aut, Xaut = seasons[2]; later = year["t"] >= SPLIT
    def one(name, make, **kw):
        t = time.time(); p = np.zeros(len(a["y"]))
        for f in (0, 1):
            for h in (False, True):
                te = (fold == f) & (late == h); p[te] = use(teach(make(), (fold != f) & (late != h), **kw), Xa[te], a["b"][te])
        m = teach(make(), np.ones(len(late), bool), **kw)
        return name, acc(p, a), acc(use(m, Xaut, aut["b"]), aut), acc(use(m, Xy, year["b"]), year, later), time.time() - t
    print(f"{'':<34}{'China, unseen':>14}{'US autumn':>11}{'US Sep-Dec':>11}")
    print(f"{'the app today':<34}{acc(a['app'], a):>14.4f}{acc(aut['app'], aut):>11.4f}{acc(year['app'], year, later):>11.4f}", flush=True)
    jobs = [(n, m, {}) for n, m in MODELS.items()] + [("Boosting, only China", MODELS["Boosting, absolute (LightGBM)"], {"us": False}), ("Boosting, only US", MODELS["Boosting, absolute (LightGBM)"], {"cn": False})]
    for n, *s, secs in sorted(Parallel(n_jobs=5, prefer="threads")(delayed(one)(n, m, **k) for n, m, k in jobs), key=lambda r: -(r[1] + r[2] + r[3])):
        print(f"{n:<34}{s[0]:>14.4f}{s[1]:>11.4f}{s[2]:>11.4f}   {secs:.0f}s")
