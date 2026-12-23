"""Round 9, step 4: does a model taught on FreshRetailNet work in other shops?

    python r9/transfer.py <r9 folder> <r7 folder with spring, summer, autumn .csv>

Taught on Chinese quick-delivery stores, tested untouched on the US baskets of
round 7, next to the live model that trained on those very shops.
"""
import os
import sys

sys.argv.insert(2, "global")
os.environ["OMP_NUM_THREADS"] = "6"
import numpy as np
import pandas as pd
from inputs import BIG, USED, fit, load, pick, predict

COLS = [c for c in USED if c != "categoryIndex"]
if __name__ == "__main__":
    d = load(sys.argv[1])
    keep = np.random.default_rng(0).choice(len(d["label"]), 700000, replace=False)
    models = fit(pick(d, keep), COLS, BIG)
    for group in (["spring", "summer"], ["autumn"]):
        t = pd.concat([pd.read_csv(f"{sys.argv[3]}/{s}.csv").query("split == 'test'") for s in group])
        te = {c: t[c].to_numpy(float) for c in COLS}
        y, ours = t.label.to_numpy(float), predict(models, te, COLS)
        live = t.production.to_numpy(float)
        for name, p in (("live v11, trained on these shops", live), ("pre-trained only, never saw them", ours), ("half and half", (live + ours) / 2), ("70% live, 30% pre-trained", .7 * live + .3 * ours)):
            e = np.abs(np.round(p) - y)
            print(f"{'+'.join(group):<15}{name:<36} accuracy {1 - e.sum() / y.sum():.4f}  error {e.mean():.4f}  bias {np.mean(p - y):+.2f}", flush=True)
