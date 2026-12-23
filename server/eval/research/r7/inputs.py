"""Round 7: do extra inputs help on real baskets?

    python r7/inputs.py <folder with the season .csv and .csv.gz files>

Adds candidate inputs to the rows of r7/rows.js, each computed only from hours
that had ended before the forecast hour began, and measures them on spring and
summer. Autumn is left for the final check.
"""
import gzip
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "1")
import numpy as np
import pandas as pd
from joblib import Parallel, delayed

sys.path.insert(0, str(Path(__file__).parent))
from bench import Ratio, hgb, score

PRODUCTS = json.loads((Path(__file__).parents[3] / "data/grocery-history/products.json").read_text("utf-8"))
CATS = list(dict.fromkeys(p["category"] for p in PRODUCTS))
CAT_OF = {p["sku"]: CATS.index(p["category"]) for p in PRODUCTS}


def units(gz):
    """Units sold per store, category and hour since the season's first midnight."""
    rows = [line.split(",") for line in gzip.open(gz, "rt").read().split("\n")[1:] if line]
    stores = sorted({r[2] for r in rows})
    u = np.zeros((len(stores), len(CATS), 22 * 24))
    for day, minute, store, items in rows:
        for item in items.split(" "):
            sku, qty = item.split(":")
            u[stores.index(store), CAT_OF[sku], int(day) * 24 + int(minute) // 60] += int(qty)
    return stores, u


def add_inputs(df, stores, u):
    test0 = df[df.split == "test"].groupby("origin").t.min()
    start = int(test0.iloc[0]) - (int(test0.index[0]) * 24 + 1) * 3600000
    h = ((df.t - start) // 3600000 - 1).to_numpy(int)
    s, c = df.area.map(stores.index).to_numpy(), df.category.map(CATS.index).to_numpy()
    total, chain = u.sum(1), u.sum(0)
    out = {k: np.zeros(len(df)) for k in ("mean14", "near14", "weekday", "today3", "today6", "today24", "store1", "store3", "chain3", "lastWeek3")}
    for i, (S, C, H) in enumerate(zip(s, c, h)):
        days = [H - 24 * d for d in range(1, 15) if H - 24 * d >= 0]
        n = max(len(days), 1)
        out["mean14"][i] = sum(u[S, C, d] for d in days) / n
        out["near14"][i] = sum(u[S, C, max(d - 1, 0):d + 2].sum() / 3 for d in days) / n
        def pace(a, k):
            """The last k hours against the same hours of the days before (1 = as usual)."""
            now = a[max(H - k, 0):H].sum()
            before = [a[H - k - 24 * d:H - 24 * d].sum() for d in range(1, 15) if H - k - 24 * d >= 0]
            return (now + 2) / (np.mean(before) + 2) if before else 1
        out["today3"][i], out["today6"][i], out["today24"][i] = pace(u[S, C], 3), pace(u[S, C], 6), pace(u[S, C], 24)
        out["store1"][i], out["store3"][i], out["chain3"][i] = pace(total[S], 1), pace(total[S], 3), pace(chain[C], 3)
        week = u[S, C, max(H - 169, 0):H - 166].sum() / 3 if H >= 168 else out["near14"][i]
        out["lastWeek3"][i] = week
        # This weekday's hours a week and two weeks ago against those weeks' averages, over all stores.
        around = lambda x: chain[C, max(x - 2, 0):x + 3].sum()
        usual = np.mean([around(d) for d in days]) if days else 1
        same = [around(H - 168 * w) for w in (1, 2) if H - 168 * w >= 0]
        out["weekday"][i] = (np.mean(same) + 5) / (usual + 5) if same else 1
    return df.assign(**out)


SETS = {
    "current inputs": [],
    "+ same hour, 14 days": ["mean14", "near14"],
    "+ weekday": ["weekday", "lastWeek3"],
    "+ today's pace": ["today3", "today6", "today24"],
    "+ whole store, all stores": ["store1", "store3", "chain3"],
    "+ all of them": ["mean14", "near14", "weekday", "lastWeek3", "today3", "today6", "today24", "store1", "store3", "chain3"],
}
SMALL = dict(max_iter=400, learning_rate=0.03, max_leaf_nodes=8)
KINDS = {"median": lambda: Ratio(hgb("absolute_error", **SMALL)), "mean": lambda: Ratio(hgb("poisson", **{**SMALL, "max_iter": 200}))}
ALL = SETS["+ all of them"]

if __name__ == "__main__":
    data = Path(sys.argv[1])
    frames = {}
    for season in ("spring", "summer", "autumn"):
        cache = data / f"{season}.inputs.pkl"
        if not cache.exists():
            add_inputs(pd.read_csv(data / f"{season}.csv"), *units(data / f"{season}.csv.gz")).to_pickle(cache)
        frames[season] = pd.read_pickle(cache)

    def one(kind, extra, g):
        g = g.drop(columns=[c for c in ALL if c not in extra])
        tr, te = g[g.split == "train"], g[g.split == "test"]
        return te, KINDS[kind]().fit(tr).predict(te)

    for kind in KINDS:
        for name, extra in SETS.items():
            jobs = [g for s in ("spring", "summer") for _, g in frames[s].groupby("origin")]
            res = Parallel(n_jobs=8)(delayed(one)(kind, extra, g) for g in jobs)
            r = score(pd.concat([a for a, _ in res]), np.concatenate([b for _, b in res]))
            print(f"{kind:<8}{name:<28} acc {r['accuracy']:.4f}  mae {r['mae']:.4f}  busy {r['busyMae']:.3f}  hit {r['hit']:.4f}  bias {r['bias']:+.2f}", flush=True)
