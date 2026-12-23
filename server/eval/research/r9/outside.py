"""Round 9, step 7: the shared daily model on US shops it has never seen.

    python r9/outside.py <r9 folder> <year folder (r8)> <seasons folder (r7)>
"""
import gzip
import json
import sys
from pathlib import Path

import lightgbm as lgb
import numpy as np
from daily import HISTORY, PARAMS, ROUNDS, rows

PRODUCTS = json.loads((Path(__file__).parents[3] / "data/grocery-history/products.json").read_text("utf-8"))
CATS = list(dict.fromkeys(p["category"] for p in PRODUCTS)); CAT = {p["sku"]: CATS.index(p["category"]) for p in PRODUCTS}


def daily_units(gz, days):
    lines = [l.split(",") for l in gzip.open(gz, "rt").read().split("\n")[1:] if l]
    stores = sorted({l[2] for l in lines}); u = np.zeros((1, len(stores), len(CATS), days))
    for day, _, store, items in lines:
        for item in items.split(" "):
            sku, qty = item.split(":"); u[0, stores.index(store), CAT[sku], int(day)] += int(qty)
    return u


def features(u):  # every US file starts on a Monday
    parts = [rows(u, None, a, first_weekday=0) for a in (1, 2)]
    d = {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}
    return d, np.column_stack([d[c] for c in HISTORY])


if __name__ == "__main__":
    t = dict(np.load(f"{sys.argv[1]}/daily.npz")); Xt = np.column_stack([t[c] for c in HISTORY])
    fit = lambda X, r, w: lgb.train(PARAMS, lgb.Dataset(X, r.clip(0, 5), weight=w), ROUNDS)
    shared = fit(Xt, t["y"] / t["b"], t["b"])
    sets = {"one year, 3 shops": daily_units(f"{sys.argv[2]}/orders.csv.gz", 364), **{s: daily_units(f"{sys.argv[3]}/{s}.csv.gz", 21) for s in ("spring", "summer", "autumn")}}
    for name, u in sets.items():
        d, X = features(u)
        p = np.clip(shared.predict(X), 0.2, 4) * d["b"]
        acc = lambda q, m: 1 - np.abs(np.round(q) - d["y"])[m].sum() / d["y"][m].sum()
        for a in (1, 2):
            m = d["ahead"] == a
            print(f"{name:<20}{a} ahead  same day last week {acc(d['lastWeek'], m):.4f}  app {acc(d['app'], m):.4f}  shared {acc(p, m):.4f}  half and half {acc((p + d['app']) / 2, m):.4f}", flush=True)
