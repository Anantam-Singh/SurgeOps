"""Round 10, step 4: how accurate could a perfect forecast be?

    python r10/ceiling.py <year folder (r8)> <seasons folder (r7)>

Even knowing the exact average for a shop, category and hour (or day), chance
decides who comes in and how many each one buys. Shoppers are drawn as Poisson
arrivals, with real basket sizes, around an average as uneven as real sales.
"""
import gzip
import sys

import numpy as np

sys.path.insert(0, str(__import__("pathlib").Path(__file__).parents[1] / "r9"))
from outside import CAT, CATS

rng = np.random.default_rng(0)
for name, path, days in (("three shops, whole year", f"{sys.argv[1]}/orders.csv.gz", 364), ("chain, autumn", f"{sys.argv[2]}/autumn.csv.gz", 21)):
    sizes = {}; lines = [l.split(",") for l in gzip.open(path, "rt").read().split("\n")[1:] if l]; stores = sorted({l[2] for l in lines})
    orders = np.zeros((len(stores), len(CATS), days, 24)); units = np.zeros_like(orders)
    for day, minute, store, items in lines:
        q = {}
        for it in items.split(" "): sku, n = it.split(":"); q[CAT[sku]] = q.get(CAT[sku], 0) + int(n)
        for c, n in q.items(): sizes.setdefault(c, []).append(n); i = (stores.index(store), c, int(day), int(minute) // 60); orders[i] += 1; units[i] += n
    for unit, rate in (("a day", None), ("an hour", 1)):
        if rate is None: lam = np.stack([orders[..., d % 7::7, :].sum(-1).mean(-1) for d in range(days)], -1)
        else: lam = np.stack([orders[..., [x for x in range(days) if (x % 7 >= 5) == (d % 7 >= 5)], :].mean(2) for d in range(days)], 2)
        err = tot = 0
        for c in range(len(CATS)):
            s = np.array(sizes[c]); l = lam[:, c].ravel(); l = l[l > 0]
            draws = np.zeros((41, len(l)))
            for k in range(41): n = rng.poisson(l); draws[k] = np.bincount(np.repeat(np.arange(len(l)), n), weights=rng.choice(s, n.sum()), minlength=len(l))
            err += np.abs(np.median(draws[1:], 0) - draws[0]).sum(); tot += draws[0].sum()
        print(f"{name:<26}{unit:<9}a perfect forecast would score {1 - err / tot:.1%}", flush=True)
