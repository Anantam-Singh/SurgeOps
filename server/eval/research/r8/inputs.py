"""Round 8, step 3: do dates, occasions, prices and location help the forecast?

    python r8/inputs.py <folder with rows-*.csv and prices.csv>

49 weeks of 2017, each forecast by models trained only on the time before it.
Inputs are chosen on January-June; July-December confirms them.
"""
import glob
import os
import sys
import warnings
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "1")
import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from sklearn.ensemble import HistGradientBoostingRegressor

warnings.filterwarnings("ignore")
START = pd.Timestamp("2017-01-02")
# The Super Bowl stands in for a big cricket final: an evening everyone watches.
OCCASIONS = {"2017-02-05": "match", "2017-02-14": "small", "2017-04-16": "holiday", "2017-05-14": "small", "2017-05-29": "holiday", "2017-07-04": "holiday",
             "2017-09-04": "holiday", "2017-10-31": "small", "2017-11-23": "holiday", "2017-12-25": "holiday", "2018-01-01": "holiday"}
KEYS = ["origin", "split", "area", "category", "hour", "label", "weight"]
SMALL = dict(max_iter=300, learning_rate=0.03, max_leaf_nodes=8, min_samples_leaf=20, l2_regularization=1.0, early_stopping=False, random_state=0)


def add_calendar(d):
    date = START + pd.to_timedelta(d.hour // 24, unit="D")
    d["dayOfMonth"] = date.dt.day
    d["daysToPayday"] = np.minimum((15 - date.dt.day) % 15, 14)
    to = np.full(len(d), 99)
    d["phase"] = ""
    for day, kind in OCCASIONS.items():
        gap = (pd.Timestamp(day) - date).dt.days.to_numpy()
        near = (gap >= 0) & (gap < to)
        to[near] = gap[near]
        # One, two and three days before are different days; so is the day itself.
        hit = (gap >= 0) & (gap <= 3)
        d.loc[hit, "phase"] = [f"{kind}{g}" for g in gap[hit]]
    d["daysToOccasion"] = np.minimum(to, 14)
    d["isOccasion"] = (to == 0).astype(int)
    return d


def add_prices(d, prices):
    """Share of sales that was discounted over the last day, and against the two weeks before."""
    H = 364 * 24
    out = {k: np.zeros(len(d)) for k in ("discountShare", "discountVsUsual", "couponShare")}
    for (s, c), g in d.groupby(["area", "category"]):
        p = prices.query("store == @s and category == @c").set_index("hour")[["list", "discount", "coupon_disc"]].reindex(range(H), fill_value=0)
        cum = {k: np.concatenate([[0], np.cumsum(p[k].to_numpy(float))]) for k in ("list", "discount", "coupon_disc")}
        h = g.hour.to_numpy()
        total = lambda k, back: cum[k][h] - cum[k][np.maximum(h - back, 0)]
        day, usual = total("discount", 24) / np.maximum(total("list", 24), 1), total("discount", 336) / np.maximum(total("list", 336), 1)
        i = d.index.get_indexer(g.index)
        out["discountShare"][i], out["discountVsUsual"][i] = day, (1 - day) / np.maximum(1 - usual, 0.1)
        out["couponShare"][i] = total("coupon_disc", 24) / np.maximum(total("list", 24), 1)
    return d.assign(**out)


def learned_uplift(d, prior=60):
    """What earlier occasions of the same kind did to sales, shrunk towards no effect."""
    tests = d[(d.split == "test") & (d.phase != "")]
    seen = tests.groupby(["origin", "phase", "category"])[["label", "profileDemand"]].sum().reset_index()
    def lookup(origin, phase, category):
        past = seen[(seen.origin < origin) & (seen.phase == phase) & (seen.category == category)]
        return (past.label.sum() + prior) / (past.profileDemand.sum() + prior)
    keys = d.loc[d.phase != "", ["origin", "phase", "category"]].drop_duplicates()
    table = {tuple(k): lookup(*k) for k in keys.to_numpy()}
    d["uplift"] = [table.get(k, 1.0) if k[1] else 1.0 for k in zip(d.origin, d.phase, d.category)]
    return d


def fit_predict(tr, te, extra, use_uplift):
    cols = FEATURES + extra
    b = lambda x: np.maximum(x.profileDemand.to_numpy(float), 0.25) * (x.uplift.to_numpy() if use_uplift else 1)
    X, y, base = tr[cols].to_numpy(float), tr.label.to_numpy(float), b(tr)
    preds = [HistGradientBoostingRegressor(loss=loss, **SMALL).fit(X, y / base, sample_weight=tr.weight.to_numpy() * base).predict(te[cols].to_numpy(float)) * b(te)
             for loss in ("absolute_error", "poisson")]
    return np.maximum(0, np.mean(preds, axis=0))


SETS = {  # name: (columns, use the learned uplift, weeks of training)
    "current inputs": ([], False, 2),
    "+ day of month, payday": (["dayOfMonth", "daysToPayday"], False, 2),
    "+ days to an occasion": (["daysToOccasion", "isOccasion"], False, 2),
    "+ learned occasion effect": ([], True, 2),
    "+ discounts": (["discountShare", "discountVsUsual"], False, 2),
    "+ coupons": (["couponShare"], False, 2),
    "+ store": (["storeIndex", "storeShare"], False, 2),
    "current, 8 weeks": ([], False, 8),
    "8 weeks + all": (["dayOfMonth", "daysToPayday", "daysToOccasion", "isOccasion", "discountShare", "discountVsUsual", "couponShare", "storeIndex", "storeShare"], True, 8),
    "8 weeks + uplift + store": (["storeIndex", "storeShare"], True, 8),
    "8 weeks + uplift + discounts": (["discountShare", "discountVsUsual"], True, 8),
}

if __name__ == "__main__":
    data = Path(sys.argv[1])
    d = pd.concat([pd.read_csv(f) for f in glob.glob(str(data / "rows-*.csv"))], ignore_index=True)
    FEATURES = [c for c in d.columns if c not in KEYS]
    d = learned_uplift(add_prices(add_calendar(d), pd.read_csv(data / "prices.csv")))
    d["storeIndex"] = d.area.map({"A": 0, "B": 1, "C": 2})
    d["storeShare"] = d.profileDemand / d.groupby(["origin", "split", "category", "hour"]).profileDemand.transform("sum")
    d.to_pickle(data / "all.pkl")
    t = d[(d.split == "test")]
    print("sales against normal around occasions:")
    print((t[t.phase != ""].groupby(["phase", "category"])[["label", "profileDemand"]].sum().pipe(lambda x: x.label / x.profileDemand)).unstack().round(2).to_string())

    tests, trains = {o: g for o, g in d[d.split == "test"].groupby("origin")}, {o: g for o, g in d[d.split == "train"].groupby("origin")}
    def one(name, o):
        extra, up, weeks = SETS[name]
        tr = trains[o]
        if weeks > 2:  # the two weeks as before, plus older weeks at a lower weight
            older = [tests[w].assign(weight=0.5 ** ((o - w) / 2)) for w in range(max(3, o - weeks), o - 2)]
            tr = pd.concat([tr.assign(weight=0.5 ** ((o * 168 - tr.hour) / 336)), *older])
        return fit_predict(tr, tests[o], extra, up)
    globals()["FEATURES"] = FEATURES
    origins = sorted(tests)
    te = pd.concat([tests[o] for o in origins])
    y, half, near = te.label.to_numpy(float), te.origin.to_numpy() < 26, (te.phase != "").to_numpy()
    base = None
    print(f"\n{'':<30}{'Jan-Jun':>9}{'Jul-Dec':>9}{'near occasions':>16}   change in error, weeks better")
    for name in SETS:
        p = np.concatenate(Parallel(n_jobs=8, prefer="threads")(delayed(one)(name, o) for o in origins))
        e = np.abs(np.round(p) - y)
        acc = lambda m: 1 - e[m].sum() / y[m].sum()
        if base is None: base = e
        w = pd.Series(e - base).groupby(te.origin.to_numpy()).sum()
        ch = lambda m: (e[m].sum() / base[m].sum() - 1) * 100
        print(f"{name:<30}{acc(half):>9.4f}{acc(~half):>9.4f}{acc(near):>16.4f}   {ch(half):+.2f}% {ch(~half):+.2f}% near {ch(near):+.2f}%  {(w < 0).sum()}/{len(w)}", flush=True)
