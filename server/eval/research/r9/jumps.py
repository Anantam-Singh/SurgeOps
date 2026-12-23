"""Round 9: after an hour far above normal, how much sells in the next one?

    python r9/jumps.py <r9 folder> <csv from r7/rows.js, v12> [more csvs]
"""
import sys

import numpy as np
import pandas as pd

files = sys.argv[2:]
sys.argv = [sys.argv[0], sys.argv[1], "global"]
from inputs import load

def show(name, d, own=None):
    n, r, y = (np.asarray(d[k], float) for k in ("profileDemand", "recentVelocity", "label"))
    now = (np.asarray(d["recentVsProfile"], float)); last = (r + 1) / now - 1  # what was normal for the last hour
    excess = r - last
    print(f"\n{name}: {len(y)} hours\nlast hour above normal by  hours  normal now  last hour  sold next  share of the excess that stays" + ("   forecast  error  error if part of the excess is added (10% 20% 30% 40%)" if own is not None else ""))
    for lo, hi in ((0, 5), (5, 10), (10, 20), (20, 40), (40, 1e9)):
        for tag, m in (("quiet hours", n < 3), ("other", n >= 3)):
            m = m & (excess >= lo) & (excess < hi) & (r >= 2 * last)
            if m.sum() < 15: continue
            stays = ((y - n)[m].sum()) / excess[m].sum()
            line = f"{lo:>4}-{hi:<6.0f}{tag:<14}{m.sum():>7}{n[m].mean():>10.1f}{r[m].mean():>11.1f}{y[m].mean():>11.1f}{stays:>10.0%}"
            if own is not None:
                p = own[m]; e = lambda q: np.abs(np.round(q) - y[m]).mean()
                line += f"{p.mean():>20.1f}{e(p):>8.2f}   " + " ".join(f"{e(np.maximum(p, n[m] + s * excess[m])):.2f}" for s in (.1, .2, .3, .4))
            print(line)

d = load(sys.argv[1]); z = np.load(f"{sys.argv[1]}/local.npz"); i = z["i"]
show("China", {k: v[i] for k, v in d.items()}, z["p"])
for f in files:
    t = pd.read_csv(f); t = t[t.split == "test"]; show(f.split("/")[-2] + "/" + f.split("/")[-1], t, t.production.to_numpy(float))
