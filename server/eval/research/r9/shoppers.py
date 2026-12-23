"""Round 9: the floor again, only when many separate shoppers made the jump (US baskets, where orders are known).

    python r9/shoppers.py <seasons folder> <autumn.csv> <summer.csv> <spring.csv>
"""
import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

CAT = {p["sku"]: p["category"] for p in json.loads((Path(__file__).parents[3] / "data/grocery-history/products.json").read_text("utf-8"))}
for f in sys.argv[2:]:
    season = Path(f).stem
    orders, units = {}, {}
    for l in gzip.open(f"{sys.argv[1]}/{season}.csv.gz", "rt").read().split("\n")[1:]:
        if not l: continue
        day, minute, store, items = l.split(","); h = int(day) * 24 + int(minute) // 60; seen = {}
        for item in items.split(" "):
            sku, q = item.split(":"); seen[CAT[sku]] = seen.get(CAT[sku], 0) + int(q)
        for c, q in seen.items(): orders[store, c, h] = orders.get((store, c, h), 0) + 1; units[store, c, h] = units.get((store, c, h), 0) + q
    t = pd.read_csv(f); t = t[t.split == "test"]
    key = list(zip(t.area.astype(str), t.category, ((t.t - pd.Timestamp("2026-11-30", tz="Asia/Kolkata").timestamp() * 1000) / 3600e3).round().astype(int) - 1))  # rows.js puts day 0 on 30 November 2026
    match = np.mean([units.get((a, c, h - 1), 0) == r for (a, c, h), r in zip(key, t.recentVelocity)])
    shoppers = np.array([orders.get((a, c, h - 1), 0) for a, c, h in key])
    n, r, y, p = (t[k].to_numpy(float) for k in ("profileDemand", "recentVelocity", "label", "production")); last = (r + 1) / t.recentVsProfile.to_numpy(float) - 1; up = r - last
    print(f"\n{season}: hours matched {match:.1%}")
    for many in (5, 8, 10):
        for times in (2, 3, 4):
            m = (shoppers >= many) & (r >= times * (last + 1))
            if not m.any(): print(f"  {many}+ shoppers, {times}x normal: never"); continue
            stays = (y - n)[m].sum() / up[m].sum(); a = np.abs(np.round(p) - y)
            print(f"  {many}+ shoppers, {times}x normal: {m.sum():>3} hours, {stays:>4.0%} of the jump stays; error {a[m].mean():.2f} -> " + ", ".join(f"{np.abs(np.round(np.maximum(p, n + s * up)) - y)[m].mean():.2f} (keep {s:.0%})" for s in (.2, .3, .5)))
