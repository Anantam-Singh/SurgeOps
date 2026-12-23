"""Round 10: the split every script here uses.

choose   Chinese cities of group A (each forecast by a model taught on A's other
         cities in the other half of the season), and US sales 1 May to 27
         August plus the summer shops, taught on US sales before that.
confirm  Chinese cities of group B, taught on group A in the other weeks, and US
         sales after 27 August plus the autumn shops, taught on US sales before.
Settings are picked on `choose` only; `confirm` is looked at once.
"""
import json
import sys
from pathlib import Path

import lightgbm as lgb
import numpy as np

sys.path.insert(0, str(Path(__file__).parents[1] / "r9"))
from daily import HISTORY, PARAMS

MORE = ["a1", "a2", "e2", "e5", "med7", "med14", "sd14", "zero14", "trend", "ownDay", "storeDay", "catDay", "same", "sameMed", "s1", "s2", "n1", "n2", "weekday", "share", "logStore", "days", "max14"]
MAY, AUTUMN, SPLIT_CN = 120, 238, 55


def load(r9, folder):
    d = {k: dict(np.load(f"{folder}/{k}.npz")) for k in ("china", "year", "spring", "summer", "autumn")}
    cities = np.array(json.loads(Path(r9, "meta.json").read_text())["cities"]); names = np.unique(cities)
    d["china"]["city"] = np.searchsorted(names, cities[d["china"]["net"]]) % 4
    return d


def pick(d, m): return {k: v[m] for k, v in d.items()}
def join(*ds): return {k: np.concatenate([x[k] for x in ds]) for k in ds[0] if all(k in x for x in ds)}


def splits(d, stage):
    """[(name, train china, train us, test)]"""
    c, y = d["china"], d["year"]; late = c["t"] >= SPLIT_CN; out = []
    if stage == "choose":
        for f in (0, 1):
            for h in (False, True): out.append(("China", pick(c, (c["city"] == 1 - f) & (late != h)), us(d, MAY, ["spring"]), pick(c, (c["city"] == f) & (late == h))))
        t = pick(y, (y["t"] >= MAY) & (y["t"] < AUTUMN)); tr = pick(c, c["city"] <= 1)
        return out + [("US shops, May-Aug", tr, us(d, MAY, ["spring"]), t), ("US chain, summer", tr, us(d, MAY, ["spring"]), d["summer"])]
    for h in (False, True): out.append(("China", pick(c, (c["city"] <= 1) & (late != h)), us(d, AUTUMN, ["spring", "summer"]), pick(c, (c["city"] >= 2) & (late == h))))
    tr = pick(c, c["city"] <= 1)
    return out + [("US shops, Sep-Dec", tr, us(d, AUTUMN, ["spring", "summer"]), pick(y, y["t"] >= AUTUMN)), ("US chain, autumn", tr, us(d, AUTUMN, ["spring", "summer"]), d["autumn"])]


def us(d, before, seasons): return join(pick(d["year"], d["year"]["t"] < before), *[d[s] for s in seasons])


def matrix(d, cols): return np.column_stack([d[c] for c in cols]).astype(np.float32)


def teach(cn, u, cols, rounds=150, seed=0, target=None, **kw):
    """Both countries get equal say. Learns multiples of the plain forecast."""
    w = np.concatenate([cn["b"] / cn["b"].sum(), u["b"] / u["b"].sum()]); a = join(cn, u)
    r = (a["y"] / a["b"]).clip(0, 5)
    p = {**PARAMS, "num_leaves": 6, "num_threads": 4, "seed": seed, **kw}
    return lgb.train(p, lgb.Dataset(matrix(a, cols), r if target is None else target(r), weight=w * len(w) / w.sum()), rounds)


def use(ratio, d): return np.clip(ratio, .2, 4) * d["b"]
