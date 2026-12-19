"""Evaluate a set of model factories on the rolling-origin folds of several seeds, in parallel."""
import time
import numpy as np
from joblib import Parallel, delayed
from scipy.stats import poisson
from common import folds, pooled


class PoissonMedian:
    """Reports the median of the Poisson forecast distribution instead of its mean: MAE and
    WAPE (the accuracy metric) are minimised by the median, not the mean."""
    def __init__(self, inner): self.inner = inner
    def fit(self, tr): self.inner.fit(tr); return self
    def predict(self, te):
        lam = np.maximum(self.inner.predict(te), 0)
        return np.where(lam > 0, poisson.median(np.maximum(lam, 1e-9)), 0)


class Avg:
    """Equal-weight (or weighted) average of several models' forecasts."""
    def __init__(self, models, weights=None): self.models, self.weights = models, weights
    def fit(self, tr):
        for m in self.models: m.fit(tr)
        return self
    def predict(self, te):
        w = self.weights or [1 / len(self.models)] * len(self.models)
        return sum(wi * m.predict(te) for wi, m in zip(w, self.models))


def _one(name, make, data, lookback, with_train, sample):
    parts, train_parts, secs = [], [], 0.0
    for origin, tr, te in folds(data, lookback):
        if sample and len(tr) > sample:
            tr = tr.sample(sample, random_state=origin)
        m = make()
        t0 = time.time(); m.fit(tr); secs += time.time() - t0
        parts.append((te, m.predict(te)))
        if with_train:
            train_parts.append((tr, m.predict(tr)))
    return name, parts, train_parts, secs / max(1, len(parts)), len(tr)


def evaluate(factories, datasets, lookback=5, with_train=True, sample=None, n_jobs=10):
    """factories: {name: zero-arg factory}. datasets: e.g. ["s1", "s2"]. Returns {name: metrics}."""
    jobs = Parallel(n_jobs=n_jobs)(delayed(_one)(n, f, d, lookback, with_train, sample)
                                   for n, f in factories.items() for d in datasets)
    out = {}
    for name in factories:
        mine = [j for j in jobs if j[0] == name]
        res = pooled([p for j in mine for p in j[1]])
        if with_train:
            tr = pooled([p for j in mine for p in j[2]])
            res["trainMae"], res["gapMae"] = tr["mae"], res["mae"] - tr["mae"]
        res["maeSeedSd"] = float(np.std([pooled(j[1])["mae"] for j in mine]))
        res["fitSec"] = float(np.mean([j[3] for j in mine]))
        res["trainRows"] = int(np.mean([j[4] for j in mine]))
        out[name] = res
    return out


def show(results, cols=("mae", "acc", "hit", "r2", "surgeMae", "normalMae", "ewF1", "trainMae", "gapMae", "fitSec")):
    names = sorted(results, key=lambda n: results[n]["mae"])
    w = max(len(n) for n in names)
    print(f"{'model':<{w}} " + " ".join(f"{c:>9}" for c in cols))
    for n in names:
        print(f"{n:<{w}} " + " ".join(f"{results[n].get(c, float('nan')):>9.3f}" for c in cols))
