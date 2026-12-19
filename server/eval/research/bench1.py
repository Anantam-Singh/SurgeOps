"""Round 1: every model family on the same rolling-origin folds (tuning seeds only).
Reports test metrics pooled over 5 seeds x 4 origins, plus in-sample (train) MAE for the
over/under-fitting check, and fit time."""
import json, sys, time
import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from common import folds, score, pooled, TUNE_SEEDS
from models import catalog

seeds = TUNE_SEEDS if len(sys.argv) < 2 else [int(s) for s in sys.argv[1].split(",")]
out_file = sys.argv[2] if len(sys.argv) > 2 else "results/bench1.json"


def run(name, seed):
    fam, make = catalog(seed)[name]
    parts, train_parts, secs = [], [], 0.0
    for origin, tr, te in folds(f"s{seed}"):
        m = make()
        t0 = time.time(); m.fit(tr); secs += time.time() - t0
        parts.append((te, m.predict(te)))
        train_parts.append((tr, m.predict(tr)))
    return name, seed, parts, train_parts, secs / 4


names = list(catalog().keys())
jobs = Parallel(n_jobs=10)(delayed(run)(n, s) for n in names for s in seeds)
rows = []
for name in names:
    mine = [j for j in jobs if j[0] == name]
    test = pooled([p for j in mine for p in j[2]])
    train = pooled([p for j in mine for p in j[3]])
    per_seed = [pooled(j[2])["mae"] for j in mine]
    rows.append({"model": name, "family": catalog()[name][0], **{k: test[k] for k in test},
                 "trainMae": train["mae"], "trainAcc": train["acc"], "gapMae": test["mae"] - train["mae"],
                 "maeSeedSd": float(np.std(per_seed)), "fitSec": float(np.mean([j[4] for j in mine]))})
df = pd.DataFrame(rows).sort_values("mae")
pd.set_option("display.width", 250)
print(df[["model", "family", "mae", "acc", "hit", "r2", "surgeMae", "ewF1", "trainMae", "gapMae", "maeSeedSd", "fitSec"]].round(3).to_string(index=False))
import os; os.makedirs("results", exist_ok=True)
df.to_json(out_file, orient="records", indent=1)
