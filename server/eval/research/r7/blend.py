"""Round 7: blends of the median and the mean booster, with the inputs that helped.

    python r7/blend.py <folder> [autumn]

Without `autumn` it compares on spring and summer; with it, only the final check.
Run r7/inputs.py first: it saves the rows this reads.
"""
import os
import sys
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "1")
import numpy as np
import pandas as pd
from joblib import Parallel, delayed

sys.path.insert(0, str(Path(__file__).parent))
from bench import score
from inputs import ALL, KINDS

SETS = {"current": [], "weekday": ["weekday", "lastWeek3"], "weekday+14d+pace": ["weekday", "lastWeek3", "mean14", "near14", "today3", "today6", "today24"]}


def one(kind, extra, season, origin, g):
    g = g.drop(columns=[c for c in ALL if c not in extra])
    return KINDS[kind]().fit(g[g.split == "train"]).predict(g[g.split == "test"])


if __name__ == "__main__":
    data, seasons = Path(sys.argv[1]), sys.argv[2:] or ["spring", "summer"]
    groups = [(s, o, g) for s in seasons for o, g in pd.read_pickle(data / f"{s}.inputs.pkl").groupby("origin")]
    te = pd.concat([g[g.split == "test"] for _, _, g in groups])
    day = np.concatenate([[i] * (g.split == "test").sum() for i, (_, _, g) in enumerate(groups)])
    y = te.label.to_numpy(float)
    err = lambda p: np.abs(np.maximum(0, np.round(p)) - y)
    live = err(te.production.to_numpy(float))
    surging = te.recentVsProfile.to_numpy(float) >= 1.5

    def show(name, p):
        r, e = score(te, p), err(p)
        diff = np.array([(e - live)[day == d].mean() for d in range(len(groups))])
        print(f"{name:<44} acc {r['accuracy']:.4f} mae {r['mae']:.4f} rmse {r['rmse']:.3f} busy {r['busyMae']:.3f} hit {r['hit']:.4f} bias {r['bias']:+.2f}"
              f"  vs live {diff.mean():+.4f} +-{diff.std(ddof=1) / len(diff) ** 0.5:.4f}, better {(diff < 0).sum()}/{len(diff)} days", flush=True)

    show("live v10", te.production.to_numpy(float))
    for name, extra in SETS.items():
        med, mean = (np.concatenate(Parallel(n_jobs=8)(delayed(one)(k, extra, *g) for g in groups)) for k in ("median", "mean"))
        for w in (1, 0.75, 0.5, 0.25, 0):
            show(f"{name}, {w:.0%} median", w * med + (1 - w) * mean)
        show(f"{name}, mean when surging, else median", np.where(surging, mean, med))
        show(f"{name}, mean when surging, else 50/50", np.where(surging, mean, (med + mean) / 2))
