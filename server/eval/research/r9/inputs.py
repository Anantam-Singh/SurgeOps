"""Round 9, step 3: which inputs help, and does learning from many stores help?

    python r9/inputs.py <folder> local|global

local   each network learns from its own last two weeks, as SurgeOps does now
global  learned from other cities, then used on cities it has never seen
Hours when over half of a category's products were out of stock are left out:
what sold then says little about what people wanted.
"""
import json
import os
import sys
import warnings
from pathlib import Path

MODE = sys.argv[2] if len(sys.argv) > 2 else "local"
os.environ.setdefault("OMP_NUM_THREADS", "1" if MODE == "local" else "8")
import numpy as np
from joblib import Parallel, delayed
from sklearn.ensemble import HistGradientBoostingRegressor

warnings.filterwarnings("ignore")
NAMES = ["hourOfDay", "dayOfWeek", "isWeekend", "categoryIndex", "areaUtilizationPct", "weatherMultiplier", "festivalMultiplier", "recentVelocity", "sameHourMedian",
         "expectedDemand", "profileDemand", "recentVsProfile", "priorVelocity", "priorVsProfile", "thirdHourVsProfile", "sameHourLastWeek", "weekdayVsUsual"]
USED = [n for n in NAMES if n not in ("areaUtilizationPct", "weatherMultiplier", "festivalMultiplier", "expectedDemand")]
HOLIDAYS = [7, 8, 9, 34, 35, 36, 37, 38, 72, 73, 74]  # Qingming, Labour Day, Dragon Boat: days since 28 March
SETS = {
    "current inputs": [],
    "+ day off, holiday": ["dayOff", "holiday", "daysToHoliday"],
    "+ day of month, payday": ["dayOfMonth", "daysToPayday"],
    "+ weather": ["temp", "tempVsWeek", "rain", "rainVsWeek"],
    "+ discounts": ["discount", "discountVsUsual"],
    "+ campaigns": ["campaign", "campaignVsUsual"],
    "+ store": ["storeIndex", "storeShare"],
    "+ days off, weather, prices": ["dayOff", "holiday", "daysToHoliday", "temp", "tempVsWeek", "rain", "rainVsWeek", "discount", "discountVsUsual", "campaign", "campaignVsUsual"],
}
SMALL = dict(max_iter=250, learning_rate=0.04, max_leaf_nodes=8, min_samples_leaf=20, l2_regularization=1.0, early_stopping=False, random_state=0)
BIG = dict(max_iter=300, learning_rate=0.06, max_leaf_nodes=24, min_samples_leaf=200, l2_regularization=5.0, early_stopping=False, random_state=0)


def load(folder):
    folder = Path(folder)
    meta = json.loads((folder / "meta.json").read_text())
    a = np.concatenate([np.fromfile(f, np.float32).reshape(-1, 5 + len(NAMES)) for f in sorted(folder.glob("rows-*.f32"))])
    ctx = np.load(folder / "context.npz")
    n, s, c, hour = (a[:, i].astype(int) for i in range(4))
    day, h = hour // 24, hour % 24
    d = {"net": n, "store": s, "cat": c, "day": day, "week": (day - 14) // 7, "label": a[:, 4].astype(float), "city": np.array(meta["cities"])[n]}
    d.update({k: a[:, 5 + i] for i, k in enumerate(NAMES)})
    def usual(x, back):  # mean of the days before
        cum = np.concatenate([np.zeros(x.shape[:3] + (1,)), np.cumsum(x, axis=3)], axis=3)
        lo = np.maximum(day - back, 0)
        return (cum[n, s, c, day] - cum[n, s, c, lo]) / np.maximum(day - lo, 1)
    at = (n, s, c, day)
    d["temp"], d["rain"] = ctx["avg_temperature"][at], ctx["precpt"][at]
    d["tempVsWeek"], d["rainVsWeek"] = d["temp"] - usual(ctx["avg_temperature"], 7), d["rain"] - usual(ctx["precpt"], 7)
    d["discount"], d["campaign"] = ctx["discount"][at], ctx["activity_flag"][at]
    d["discountVsUsual"], d["campaignVsUsual"] = d["discount"] - usual(ctx["discount"], 14), d["campaign"] - usual(ctx["activity_flag"], 14)
    d["dayOff"] = ctx["holiday_flag"][at]
    d["holiday"] = np.isin(day, HOLIDAYS).astype(float)
    d["daysToHoliday"] = np.min([np.where(f >= day, f - day, 14) for f in HOLIDAYS], axis=0).clip(0, 14)
    month_day = (np.datetime64("2024-03-28") + day).astype("datetime64[D]")
    d["dayOfMonth"] = (month_day - month_day.astype("datetime64[M]")).astype(int) + 1
    d["daysToPayday"] = (15 - d["dayOfMonth"]) % 15
    d["storeIndex"] = s
    d["storeShare"] = d["profileDemand"] / np.maximum(1e-6, np.bincount(n * 100000 + hour * 5 + c, d["profileDemand"])[n * 100000 + hour * 5 + c])
    ok = ctx["in_stock"][n, s, c, day, h] >= 0.5
    return {k: v[ok] for k, v in d.items()}


def pick(d, m): return {k: v[m] for k, v in d.items()}
matrix = lambda d, cols: np.column_stack([d[c] for c in cols]).astype(np.float32)
base = lambda d: np.maximum(d["profileDemand"], 0.25).astype(float)


def fit(tr, cols, params, w=None):
    b = base(tr)
    w = b if w is None else w * b
    X = matrix(tr, cols)
    return [HistGradientBoostingRegressor(loss=l, **params).fit(X, tr["label"] / b, sample_weight=w) for l in ("absolute_error", "poisson")]
predict = lambda models, te, cols: np.maximum(0, np.mean([m.predict(matrix(te, cols)) for m in models], axis=0)) * base(te)


def report(name, te, p, first):
    e = np.abs(np.round(p) - te["label"])
    acc = lambda m: 1 - e[m].sum() / te["label"][m].sum()
    first = e if first is None else first
    hol, wet, promo = te["daysToHoliday"] <= 1, te["rainVsWeek"] > 4, te["discountVsUsual"] < -0.05
    ch = lambda m: f"{(e[m].sum() / first[m].sum() - 1) * 100:+6.2f}%"
    nets = np.bincount(te["net"], e - first); seen = np.bincount(te["net"]) > 0
    print(f"{name:<30}acc {acc(slice(None)):.4f}  bias {np.mean(p - te['label']):+.3f}  error {ch(slice(None))}  holidays {ch(hol)}  heavy rain {ch(wet)}  discounts {ch(promo)}  better in {(nets[seen] < -1e-9).sum()}/{seen.sum()} networks", flush=True)
    return first


if __name__ == "__main__":
    d = load(sys.argv[1])
    first = None
    if MODE == "local":
        weeks = [3, 5, 7, 8, 10]
        jobs = []
        for n in np.unique(d["net"]):
            g = pick(d, d["net"] == n)
            jobs += [(pick(g, (g["week"] >= w - 2) & (g["week"] < w)), pick(g, g["week"] == w)) for w in weeks]
        te = {k: np.concatenate([j[1][k] for j in jobs]) for k in d}
        def one(tr, t, cols):
            return predict(fit(tr, cols, SMALL, 0.5 ** ((tr["day"].max() - tr["day"]) / 5)), t, cols)
        with Parallel(n_jobs=8) as pool:
            for name, extra in SETS.items():
                first = report(name, te, np.concatenate(pool(delayed(one)(a, b, USED + extra) for a, b in jobs)), first)
    else:
        cities = np.unique(d["city"]); fold = np.searchsorted(cities, d["city"]) % 3
        test = d["week"] >= 1
        te = {k: np.concatenate([v[test & (fold == f)] for f in range(3)]) for k, v in d.items()}
        rng = np.random.default_rng(0)
        for name, extra in SETS.items():
            p = []
            for f in range(3):
                tr = np.flatnonzero((fold != f)); tr = rng.choice(tr, min(len(tr), 500000), replace=False)
                p.append(predict(fit(pick(d, tr), USED + extra, BIG), pick(d, test & (fold == f)), USED + extra))
            first = report(name, te, np.concatenate(p), first)
