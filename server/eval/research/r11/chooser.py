"""Round 11, step 9: a trained model for the sending store, against the arithmetic.

    python r11/chooser.py <folder with t/> <r9 folder>

Learns what each option turned out to be worth on the teaching networks, then
picks on networks it never saw. Worth is in units sold, trip included.
"""
import sys
from pathlib import Path

import lightgbm as lgb
import numpy as np

from common import Data

COLS = ["worth", "saved", "lost", "wasteAvoided", "units", "km", "stock", "cover", "tStock", "tCover", "lump", "tLump", "m3", "m24", "t3", "t24", "surge", "tSurge", "fresh"]
folder = Path(sys.argv[1]) / "t"; g = Data(sys.argv[1], sys.argv[2]).group


def read(names):
    out, last = [], 0
    for n in names:
        a = np.fromfile(folder / f"{n}.f32", np.float32).reshape(-1, len(COLS) + 2)
        if len(a): a[:, 0] += last; last = a[-1, 0] + 1; out.append(a)
    return np.concatenate(out)


teach = read([f"c-{n}" for n in np.flatnonzero(g <= 1)] + [f"g-{s}" for s in range(101, 113)])
tests = {"China, choosing": [f"c-{n}" for n in np.flatnonzero(g == 2)], "China, unseen": [f"c-{n}" for n in np.flatnonzero(g == 3)], "generated, unseen": [f"g-{s}" for s in range(151, 157)]}
sizes = lambda a: np.unique(a[:, 0], return_counts=True)[1]
P = dict(learning_rate=.05, num_leaves=15, min_child_samples=60, lambda_l2=5, feature_fraction=.7, bagging_fraction=.8, bagging_freq=1, num_threads=8, verbose=-1, seed=0)
X, y = teach[:, 2:], teach[:, 1]
middle = lambda a, v: v - (np.bincount(a[:, 0].astype(int), v) / np.maximum(np.bincount(a[:, 0].astype(int)), 1))[a[:, 0].astype(int)]
rank = lambda a: np.clip(np.digitize(middle(a, a[:, 1]), [-8, -3, -1, 1, 3, 8]), 0, 6)
models = {
    "trained: what it's worth": lgb.train({**P, "objective": "regression"}, lgb.Dataset(X, y), 200),
    "trained: corrects the arithmetic": lgb.train({**P, "objective": "regression"}, lgb.Dataset(X, y - teach[:, 2]), 200),
    "trained: ranks the options": lgb.train({**P, "objective": "lambdarank", "label_gain": [0, 1, 2, 4, 7, 11, 16]}, lgb.Dataset(X, rank(teach), group=sizes(teach)), 200),
}
print(f"taught on {len(np.unique(teach[:, 0])):,} decisions, {len(teach):,} options\n{'average worth of the store picked':34s}" + "".join(f"{k:>20s}" for k in tests))
data = {k: read(v) for k, v in tests.items()}
def picked(a, score):
    o = np.lexsort((-score, a[:, 0])); first = np.r_[True, np.diff(a[o, 0]) != 0]; return a[o[first], 1].mean()
how = {"nearest": lambda a: -a[:, 7], "fullest": lambda a: a[:, 8], "most days of stock": lambda a: a[:, 8] / (a[:, 9] + 1), "arithmetic (best worth)": lambda a: a[:, 2],
       "trained: what it's worth": lambda a: models["trained: what it's worth"].predict(a[:, 2:]), "trained: corrects the arithmetic": lambda a: a[:, 2] + models["trained: corrects the arithmetic"].predict(a[:, 2:]),
       "trained: ranks the options": lambda a: models["trained: ranks the options"].predict(a[:, 2:]), "best with hindsight": lambda a: a[:, 1]}
for name, f in how.items(): print(f"{name:34s}" + "".join(f"{picked(a, f(a)):20.2f}" for a in data.values()))
print(f"{'decisions':34s}" + "".join(f"{len(np.unique(a[:, 0])):20,}" for a in data.values()))

# Is the gain more than luck? The same decisions, drawn again 4,000 times.
rng = np.random.default_rng(0)
def each(a, score):
    o = np.lexsort((-score, a[:, 0])); first = np.r_[True, np.diff(a[o, 0]) != 0]; return a[o[first], 1]
print("\ncorrected minus arithmetic, units a decision (95% range)")
for k, a in data.items():
    gain = each(a, how["trained: corrects the arithmetic"](a)) - each(a, a[:, 2]); s = [gain[rng.integers(0, len(gain), len(gain))].mean() for _ in range(4000)]
    print(f"  {k:20s} {gain.mean():+.2f} ({np.percentile(s, 2.5):+.2f} to {np.percentile(s, 97.5):+.2f}); another store picked in {(gain != 0).mean():.0%} of decisions")
