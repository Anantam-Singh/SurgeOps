"""Round 9: a floor under the forecast after a jump too big to be chance.

    python r9/floor.py <r9 folder> <autumn.csv> <summer.csv> <spring.csv>

floor = normal + share * (units above normal in the last hour - free), only
when the last hour sold at least `times` its normal.
"""
import sys

import numpy as np
import pandas as pd

files = sys.argv[2:]
sys.argv = [sys.argv[0], sys.argv[1], "global"]
from inputs import load

d = load(sys.argv[1]); z = np.load(f"{sys.argv[1]}/local.npz"); i = z["i"]
sets = {"China": ({k: v[i].astype(float) for k, v in d.items() if v.dtype.kind in "fi"}, z["p"])}
for f in files:
    t = pd.read_csv(f); t = t[t.split == "test"]; sets[f.split("/")[-1][:-4]] = ({c: t[c].to_numpy(float) for c in ("profileDemand", "recentVelocity", "recentVsProfile", "label")}, t.production.to_numpy(float))
print("change in total error, and in error over the hours it touches (their number)\n" + f"{'free share times':<20}" + "".join(f"{k:>30}" for k in sets))
for free in (10, 15, 20, 30):
    for share in (.3, .5, .7):
        for times in (2, 4):
            out = []
            for v, p in sets.values():
                n, r, y = v["profileDemand"], v["recentVelocity"], v["label"]
                last = (r + 1) / v["recentVsProfile"] - 1; up = r - last
                low = np.where(r >= times * last, n + share * np.maximum(0, up - free), 0); q = np.maximum(p, low); hit = np.round(q) != np.round(p)
                a, b = np.abs(np.round(p) - y), np.abs(np.round(q) - y)
                out.append(f"{(b.sum() / a.sum() - 1) * 100:+.2f}% {(b[hit].sum() / max(a[hit].sum(), 1) - 1) * 100:+6.1f}% ({hit.sum()})")
            print(f"{free:>4} {share:>5} {times:>5}     " + "".join(f"{o:>30}" for o in out))
