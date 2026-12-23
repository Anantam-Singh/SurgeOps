"""Round 9: how much of the shared daily model to use next to the plain formula.

    python r9/mix.py <r9 folder> <year folder (r8)> <seasons folder (r7)>      (same splits as models.py)
"""
import json
import sys

import numpy as np
from daily import HISTORY
from models import SPLIT, Lgb
from outside import daily_units, features

a = dict(np.load(f"{sys.argv[1]}/daily.npz")); Xa = np.column_stack([a[c] for c in HISTORY])
city = np.array(json.loads(open(f"{sys.argv[1]}/meta.json").read())["cities"])[a["net"]]; fold, late = np.searchsorted(np.unique(city), city) % 2, a["t"] >= 55
year, Xy = features(daily_units(f"{sys.argv[2]}/orders.csv.gz", 364)); before = year["t"] < SPLIT
seasons = [features(daily_units(f"{sys.argv[3]}/{s}.csv.gz", 21)) for s in ("spring", "summer", "autumn")]
Xu = np.concatenate([Xy[before]] + [x for _, x in seasons[:2]]); yu, bu = (np.concatenate([year[k][before]] + [s[k] for s, _ in seasons[:2]]) for k in ("y", "b"))
rng = np.random.default_rng(0)
def teach(mask):
    i = rng.permutation(np.flatnonzero(mask))[:60000]; w = np.concatenate([a["b"][i] / a["b"][i].sum(), bu / bu.sum()])
    return Lgb(150, num_leaves=6).fit(np.concatenate([Xa[i], Xu]), np.concatenate([a["y"][i] / a["b"][i], yu / bu]).clip(0, 5), w * len(w))
use = lambda m, X, b: np.clip(m.predict(X), 0.2, 4) * b
p = np.zeros(len(a["y"]))
for f in (0, 1):
    for h in (False, True):
        te = (fold == f) & (late == h); p[te] = use(teach((fold != f) & (late != h)), Xa[te], a["b"][te])
m = teach(np.ones(len(late), bool)); aut, Xaut = seasons[2]; later = year["t"] >= SPLIT
sets = {"China, unseen": (a, p, slice(None)), "US autumn": (aut, use(m, Xaut, aut["b"]), slice(None)), "US Sep-Dec": (year, use(m, Xy, year["b"]), later)}
print("share of the model  " + "  ".join(sets))
for q in (0, .3, .5, .7, .85, 1):
    print(f"{q:>18.0%}  " + "  ".join(f"{1 - np.abs(np.round((1 - q) * d['app'] + q * v) - d['y'])[k].sum() / d['y'][k].sum():.4f}" for d, v, k in sets.values()))
