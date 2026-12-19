"""v6 lab: the production ensemble in scikit-learn on data/ (production features + truth columns), for the error breakdown and fast candidate tests."""
import numpy as np
import pandas as pd
from pathlib import Path
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import PoissonRegressor

import os
DATA = Path(os.environ.get("LAB_DATA", Path(__file__).parent / "data"))
HOUR, DAY = 3600_000, 24 * 3600_000
F14 = ["hourOfDay", "dayOfWeek", "isWeekend", "categoryIndex", "areaUtilizationPct", "weatherMultiplier",
       "festivalMultiplier", "recentVelocity", "sameHourMedian", "expectedDemand", "profileDemand", "recentVsProfile",
       "priorVelocity", "priorVsProfile"]
ABS = dict(loss="absolute_error", learning_rate=0.03, max_leaf_nodes=8, min_samples_leaf=20, max_iter=400,
           l2_regularization=1.0, early_stopping=False, random_state=0)
POI = dict(ABS, loss="poisson", max_iter=150)
_cache = {}


def load(name):
    if name not in _cache:
        d = pd.read_csv(DATA / f"{name}.csv")
        d["ratio3"] = d["ratio3"].fillna(d["priorVsProfile"])
        _cache[name] = d
    return _cache[name]


def folds(name, lookback=14):
    d = load(name)
    for origin, g in d.groupby("origin"):
        tr, te = g[g.split == "train"], g[g.split == "test"]
        tr = tr[tr.t > tr.t.max() - lookback * DAY]
        yield origin, tr, te


def safe_log(x):
    return np.log(np.maximum(np.asarray(x, float), 1e-6))


def glm_design(d, extra=()):
    h = d.hourOfDay.to_numpy(float)
    cat = d.categoryIndex.to_numpy(int)
    cols = [safe_log(d.profileDemand + 0.5), safe_log(d.recentVsProfile), np.log1p(d.recentVelocity), np.log1p(d.sameHourMedian),
            safe_log(d.festivalMultiplier), safe_log(d.weatherMultiplier), d.isWeekend.to_numpy(float),
            np.sin(2 * np.pi * h / 24), np.cos(2 * np.pi * h / 24), (cat == 0) * 1.0, (cat == 1) * 1.0, (cat == 2) * 1.0,
            safe_log(d.priorVsProfile), np.log1p(d.priorVelocity)]
    cols += [c(d) for c in extra]
    return np.column_stack(cols)


def recency(tr, half=5):
    return 0.5 ** ((tr.t.max() - tr.t.to_numpy(float)) / DAY / half)


class V5:
    """Production v5: 0.5 abs-boosting (Poisson booster when last hour >= 1.5x normal) + 0.5 Poisson GLM."""
    feats = F14
    glm_extra = ()
    switch = 1.5
    w = 0.5

    def X(self, d):
        return d[self.feats].to_numpy(float)

    def fit(self, tr):
        sw = recency(tr)
        X = self.X(tr)
        self.h = HistGradientBoostingRegressor(**ABS).fit(X, tr.label, sample_weight=sw)
        self.p = HistGradientBoostingRegressor(**POI).fit(X, tr.label, sample_weight=sw) if self.switch else None
        self.g = PoissonRegressor(alpha=1e-4, max_iter=1000).fit(glm_design(tr, self.glm_extra), tr.label, sample_weight=sw)
        return self

    def parts(self, te):
        X = self.X(te)
        med = self.h.predict(X)
        boost = np.where(te.recentVsProfile.to_numpy(float) >= self.switch, self.p.predict(X), med) if self.switch else med
        return np.maximum(0, boost), np.maximum(0, self.g.predict(glm_design(te, self.glm_extra)))

    def predict(self, te):
        a, b = self.parts(te)
        return self.w * a + (1 - self.w) * b


def phase(te):
    ev_now, ev_prev, same, fest = te.evNow.to_numpy(float), te.evPrev.to_numpy(float), te.evSame.to_numpy(int), te.festM.to_numpy(float)
    out = np.full(len(te), "normal", dtype=object)
    out[fest > 1] = "festival"
    out[(ev_now == 1) & (ev_prev > 1)] = "event just ended"
    out[(ev_now > 1) & (same == 0)] = "event onset (1st hour)"
    out[(same == 1)] = "event continuing"
    return out


def score(te, pred):
    y = te.label.to_numpy(float)
    p = np.maximum(0, np.round(pred))
    err = p - y
    s = te.isSurge.to_numpy(bool)
    m5 = te.median5d.to_numpy(float)
    flag = (m5 > 0) & (p >= 1.5 * m5)
    tp, fp, fn = (flag & s).sum(), (flag & ~s).sum(), (~flag & s).sum()
    prec = tp / (tp + fp) if tp + fp else 0
    rec = tp / (tp + fn) if tp + fn else 0
    ss = ((y - y.mean()) ** 2).sum()
    return dict(n=len(y), mae=np.abs(err).mean(), acc=1 - np.abs(err).sum() / y.sum(), hit=(np.abs(err) <= np.maximum(2, 0.2 * y)).mean(),
                r2=1 - (err ** 2).sum() / ss, surgeMae=np.abs(err[s]).mean(), surgeBias=err[s].mean(), normalMae=np.abs(err[~s]).mean(),
                ewF1=2 * prec * rec / (prec + rec) if prec + rec else 0)


def run(model_factory, seeds, lookback=14, n_jobs=10):
    from joblib import Parallel, delayed

    def one(seed):
        return [(te, model_factory().fit(tr).predict(te)) for _, tr, te in folds(seed, lookback)]
    parts = [p for ps in Parallel(n_jobs=n_jobs)(delayed(one)(s) for s in seeds) for p in ps]
    te = pd.concat([t for t, _ in parts])
    pred = np.concatenate([p for _, p in parts])
    return te, pred


def fmt(r):
    return (f"MAE {r['mae']:.3f} acc {r['acc']*100:.2f} hit {r['hit']*100:.1f} r2 {r['r2']:.3f} | surge {r['surgeMae']:.2f} "
            f"bias {r['surgeBias']:+.2f} | normal {r['normalMae']:.2f} | EW {r['ewF1']*100:.1f}")
