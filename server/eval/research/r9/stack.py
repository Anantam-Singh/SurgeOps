"""Round 9, step 5: a local forecast, corrected by effects learned elsewhere.

    python r9/stack.py <folder> local      (once: each network's own forecasts)
    python r9/stack.py <folder> correct    (what a shared correction adds)

The correction is taught on other cities and scored on cities it never saw.
"""
import os
import sys

STAGE = sys.argv[2]
sys.argv[2] = "local" if STAGE == "local" else "global"
os.environ["OMP_NUM_THREADS"] = "1" if STAGE == "local" else "4"
import numpy as np
from joblib import Parallel, delayed
from inputs import SMALL, USED, fit, load, matrix, pick, predict, report

OUT = f"{sys.argv[1]}/local.npz"
DAYS, WEATHER, PRICES = ["dayOff", "holiday", "daysToHoliday", "isWeekend"], ["temp", "tempVsWeek", "rain", "rainVsWeek"], ["discount", "discountVsUsual", "campaign", "campaignVsUsual"]
SETS = {
    "nothing but the hour": [],
    "+ days off and holidays": DAYS,
    "+ weather": WEATHER,
    "+ discounts, campaigns": PRICES,
    "+ day of month": ["dayOfMonth"],
    "+ days off, weather, prices": DAYS + WEATHER + PRICES,
    "all, as changes only": ["dayOff", "holiday", "daysToHoliday", "isWeekend", "tempVsWeek", "rainVsWeek", "discountVsUsual", "campaignVsUsual"],
}

if __name__ == "__main__":
    d = load(sys.argv[1])
    if STAGE == "local":
        jobs = [(n, w) for n in np.unique(d["net"]) for w in range(2, 12)]
        def one(n, w):
            i = np.flatnonzero((d["net"] == n) & (d["week"] == w)); tr = pick(d, (d["net"] == n) & (d["week"] >= w - 2) & (d["week"] < w))
            return i, predict(fit(tr, USED, SMALL, 0.5 ** ((tr["day"].max() - tr["day"]) / 5)), pick(d, i), USED)
        res = Parallel(n_jobs=9, prefer="processes")(delayed(one)(*j) for j in jobs)
        np.savez(OUT, i=np.concatenate([r[0] for r in res]), p=np.concatenate([r[1] for r in res]))
        sys.exit()
    z = np.load(OUT); d = pick(d, z["i"]); p = np.maximum(z["p"], 0.05)
    cities = np.unique(d["city"]); fold = np.searchsorted(cities, d["city"]) % 4
    first = report("local forecast alone", d, p, None)
    # Weather, days off and prices belong to a day, so the effect is learned from a day's total.
    import lightgbm as lgb
    key = ((d["net"] * 6 + d["store"]) * 5 + d["cat"]) * 100 + d["day"]
    _, at, back = np.unique(key, return_index=True, return_inverse=True)
    day = pick(d, at)
    sold, expected = np.bincount(back, d["label"]), np.bincount(back, p)
    ratio, weight = np.clip(sold / np.maximum(expected, 1), 0, 6), expected
    params = dict(learning_rate=0.05, num_leaves=12, min_data_in_leaf=150, lambda_l2=5, max_bin=127, num_threads=8, verbose=-1, seed=0)
    results = {}
    for loss in ("regression_l1", "l2"):
        for name, extra in SETS.items():
            X, out = matrix(day, ["cat"] + extra), np.ones(len(at))
            for f in range(4):
                tr, te = (fold[at] != f) & (expected > 5), fold[at] == f
                out[te] = lgb.train({**params, "objective": loss}, lgb.Dataset(X[tr], ratio[tr], weight=weight[tr]), 200).predict(X[te])
            results[name, loss] = np.clip(out, 0.5, 2.5)
            e = np.abs(sold - expected * out).sum() / np.abs(sold - expected).sum() - 1
            print(f"day totals {e * 100:+.1f}%", end="  ")
            report(f"{name} ({loss[-2:]})", d, results[name, loss][back] * p, first)
    np.savez(f"{sys.argv[1]}/correction.npz", ratio=ratio, weight=weight)
