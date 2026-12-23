"""Round 7: every model family on real supermarket baskets.

    python r7/bench.py <folder with spring.csv, summer.csv, autumn.csv> [name filter]

Models are chosen on spring and summer. Autumn is the season the app ships
with; it is only used to confirm the choice. Every score is for hours after the
model's training data ends. Writes results/v11/real_bench.json.
"""
import json
import os
import sys
import time
import warnings
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "1")
import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from sklearn.ensemble import ExtraTreesRegressor, GradientBoostingRegressor, HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import PoissonRegressor, Ridge
from sklearn.neighbors import KNeighborsRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVR
from sklearn.tree import DecisionTreeRegressor

warnings.filterwarnings("ignore")
HERE = Path(__file__).parent
CHOOSE, CONFIRM = ["spring", "summer"], ["autumn"]
F = ["hourOfDay", "dayOfWeek", "isWeekend", "categoryIndex", "areaUtilizationPct", "weatherMultiplier", "festivalMultiplier",
     "recentVelocity", "sameHourMedian", "expectedDemand", "profileDemand", "recentVsProfile"]
FLOOR = 0.25


def feats(df):
    return [c for c in df.columns if c not in ("origin", "split", "area", "category", "t", "label", "median5d", "lastWeek", "weight", "production")]


base = lambda df: np.maximum(df.profileDemand.to_numpy(float), FLOOR)
X = lambda df: df[feats(df)].to_numpy(float)


class Column:
    """No learning: the forecast is one of the columns."""
    def __init__(self, get): self.get = get
    def fit(self, tr): return self
    def predict(self, te): return self.get(te)


class Units:
    """Learns units directly."""
    def __init__(self, est, weighted=True): self.est, self.weighted = est, weighted
    def fit(self, tr):
        kw = {"sample_weight": tr.weight.to_numpy()} if self.weighted else {}
        self.est.fit(X(tr), tr.label.to_numpy(float), **kw); return self
    def predict(self, te): return self.est.predict(X(te))


class Ratio(Units):
    """Learns demand as a multiple of the hour's normal level."""
    def fit(self, tr):
        b = base(tr)
        kw = {"sample_weight": tr.weight.to_numpy() * b} if self.weighted else {}
        self.est.fit(X(tr), tr.label.to_numpy(float) / b, **kw); return self
    def predict(self, te): return self.est.predict(X(te)) * base(te)


class Glm:
    """Log-linear Poisson model, with a flag per category."""
    def __init__(self, alpha=1e-4, cats=5): self.est, self.cats = PoissonRegressor(alpha=alpha, max_iter=2000), cats
    def design(self, d):
        h = 2 * np.pi * d.hourOfDay.to_numpy(float) / 24
        log1 = lambda c: np.log1p(np.maximum(0, d[c].to_numpy(float)))
        cols = [np.log(d.profileDemand + 0.5), np.log(np.maximum(d.recentVsProfile, 1e-6)), log1("recentVelocity"), log1("sameHourMedian"),
                d.isWeekend.to_numpy(float), np.sin(h), np.cos(h), np.log(np.maximum(d.priorVsProfile, 1e-6)), log1("priorVelocity")]
        return np.column_stack(cols + [(d.categoryIndex == k).to_numpy(float) for k in range(self.cats)])
    def fit(self, tr):
        self.scale = StandardScaler().fit(self.design(tr))
        self.est.fit(self.scale.transform(self.design(tr)), tr.label.to_numpy(float), sample_weight=tr.weight.to_numpy()); return self
    def predict(self, te): return self.est.predict(self.scale.transform(self.design(te)))


class Mix:
    """Weighted average of several models."""
    def __init__(self, parts, weights=None): self.parts, self.w = parts, weights or [1 / len(parts)] * len(parts)
    def fit(self, tr):
        for p in self.parts: p.fit(tr)
        return self
    def predict(self, te): return sum(w * p.predict(te) for w, p in zip(self.w, self.parts))


def hgb(loss, **kw):
    return HistGradientBoostingRegressor(loss=loss, **{**dict(max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=20,
                                                              l2_regularization=1.0, early_stopping=False, random_state=0), **kw})


def lgbm(objective, **kw):
    from lightgbm import LGBMRegressor
    return LGBMRegressor(objective=objective, **{**dict(n_estimators=300, learning_rate=0.03, num_leaves=8, min_child_samples=40, subsample=0.8,
                                                        subsample_freq=1, colsample_bytree=0.8, reg_lambda=1, verbose=-1, n_jobs=1, random_state=0), **kw})


scaled = lambda est: make_pipeline(StandardScaler(), est)
small = dict(max_iter=400, learning_rate=0.03, max_leaf_nodes=8)
profile = lambda: Column(lambda d: d.profileDemand.to_numpy(float))
rf = lambda: RandomForestRegressor(200, min_samples_leaf=10, max_features=0.5, random_state=0)
et = lambda: ExtraTreesRegressor(200, min_samples_leaf=10, max_features=0.7, random_state=0)
mlp = lambda: scaled(MLPRegressor(hidden_layer_sizes=(32, 16), alpha=1e-2, max_iter=500, early_stopping=True, random_state=0))

MODELS = {
    "Live model v10 (JavaScript)": ("Ensemble", lambda: Column(lambda d: d.production.to_numpy(float))),
    "Last hour": ("No learning", lambda: Column(lambda d: d.recentVelocity.to_numpy(float))),
    "Same hour last week": ("No learning", lambda: Column(lambda d: d.lastWeek.to_numpy(float))),
    "5-day same-hour median": ("No learning", lambda: Column(lambda d: d.median5d.to_numpy(float))),
    "Normal level": ("No learning", profile),
    "Ridge regression": ("Linear", lambda: Units(scaled(Ridge(1.0)), weighted=False)),
    "Poisson GLM": ("Linear", Glm),
    "k-nearest neighbours": ("Neighbours", lambda: Units(scaled(KNeighborsRegressor(40, weights="distance")), weighted=False)),
    "Support vector regression": ("Kernel", lambda: Units(scaled(SVR(C=5, epsilon=0.5)), weighted=False)),
    "Decision tree": ("Tree", lambda: Units(DecisionTreeRegressor(min_samples_leaf=30, random_state=0))),
    "Random forest": ("Bagging", lambda: Units(rf())),
    "Random forest, multiples": ("Bagging", lambda: Ratio(rf())),
    "Extra trees": ("Bagging", lambda: Units(et())),
    "Extra trees, multiples": ("Bagging", lambda: Ratio(et())),
    "Classic gradient boosting": ("Boosting", lambda: Units(GradientBoostingRegressor(n_estimators=200, learning_rate=0.05, max_depth=3, min_samples_leaf=20, subsample=0.7, random_state=0))),
    "Boosting, squared loss": ("Boosting", lambda: Units(hgb("squared_error", **small))),
    "Boosting, Poisson loss": ("Boosting", lambda: Units(hgb("poisson", **small))),
    "Boosting, absolute loss": ("Boosting", lambda: Units(hgb("absolute_error", **small))),
    "Boosting, absolute loss, multiples": ("Boosting", lambda: Ratio(hgb("absolute_error", **small))),
    "Boosting, Poisson loss, multiples": ("Boosting", lambda: Ratio(hgb("poisson", **{**small, "max_iter": 150}))),
    "LightGBM, absolute loss": ("Boosting", lambda: Units(lgbm("mae"))),
    "LightGBM, Poisson loss": ("Boosting", lambda: Units(lgbm("poisson"))),
    "Neural network": ("Neural", lambda: Units(mlp(), weighted=False)),
    "Neural network, multiples": ("Neural", lambda: Ratio(mlp(), weighted=False)),
    "GLM + normal level": ("Ensemble", lambda: Mix([Glm(), profile()])),
    "GLM + absolute boosting": ("Ensemble", lambda: Mix([Glm(), Units(hgb("absolute_error", **small))])),
    "GLM + extra trees": ("Ensemble", lambda: Mix([Glm(), Units(et())])),
    "GLM + extra trees + absolute boosting": ("Ensemble", lambda: Mix([Glm(), Units(et()), Units(hgb("absolute_error", **small))])),
}


def score(te, pred):
    y, p = te.label.to_numpy(float), np.maximum(0, np.round(pred))
    err = np.abs(p - y)
    normal = np.maximum(te.profileDemand.to_numpy(float), 1)
    # Hours well above normal by the detector's own test (+50% and 2.5 deviations).
    busy = (y >= 1.5 * normal) & ((y - normal) / np.sqrt(1.314 * normal) >= 2.5)
    return {"accuracy": 1 - err.sum() / y.sum(), "mae": err.mean(), "rmse": float(np.sqrt((err ** 2).mean())), "bias": float((p - y).mean()),
            "hit": float((err <= np.maximum(2, 0.2 * p)).mean()), "r2": 1 - (err ** 2).sum() / ((y - y.mean()) ** 2).sum(),
            "busyMae": err[busy].mean(), "busyHours": int(busy.sum()), "hours": len(y)}


def run(name, season, origin, tr, te):
    m = MODELS[name][1]()
    t = time.time(); m.fit(tr); secs = time.time() - t
    return name, season, origin, te, np.asarray(m.predict(te), float), secs


if __name__ == "__main__":
    data, only = Path(sys.argv[1]), sys.argv[2].lower() if len(sys.argv) > 2 else ""
    seasons = {s: pd.read_csv(data / f"{s}.csv") for s in CHOOSE + CONFIRM}
    names = [n for n in MODELS if only in n.lower()]
    jobs = Parallel(n_jobs=8)(delayed(run)(n, s, o, g[g.split == "train"], g[g.split == "test"])
                              for n in names for s, df in seasons.items() for o, g in df.groupby("origin"))
    rows, daily = [], {}
    for n in names:
        mine = [j for j in jobs if j[0] == n]
        pool = lambda group: score(pd.concat([j[3] for j in mine if j[1] in group]), np.concatenate([j[4] for j in mine if j[1] in group]))
        daily[n] = [score(j[3], j[4])["mae"] for j in mine]
        rows.append({"model": n, "family": MODELS[n][0], "choose": pool(CHOOSE), "confirm": pool(CONFIRM), "fitSeconds": float(np.mean([j[5] for j in mine]))})
    rows.sort(key=lambda r: r["choose"]["mae"])
    live = daily.get("Live model v10 (JavaScript)")
    print(f"{'model':<40}{'acc':>7}{'mae':>7}{'hit':>7}{'busy':>7} |{'acc':>7}{'mae':>7}{'hit':>7}{'busy':>7}  days better than live / 21")
    for r in rows:
        if live: r["daysBetterThanLive"] = int(sum(a < b for a, b in zip(daily[r["model"]], live)))
        c, k = r["choose"], r["confirm"]
        print(f"{r['model']:<40}" + "".join(f"{v:>7.3f}" for v in (c["accuracy"], c["mae"], c["hit"], c["busyMae"])) + " |"
              + "".join(f"{v:>7.3f}" for v in (k["accuracy"], k["mae"], k["hit"], k["busyMae"])) + f"  {r.get('daysBetterThanLive', '')}")
    if not only:
        out = HERE.parent / "results/v11"; out.mkdir(parents=True, exist_ok=True)
        (out / "real_bench.json").write_text(json.dumps(rows, indent=1))
