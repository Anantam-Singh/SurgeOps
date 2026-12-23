"""Round 11: which hours teach, which choose, and which only confirm.

            teach                              choose                    confirm (looked at once)
benchmark   (never)                            seeds 3, 4, 5             seeds 42, 1, 2 of the official benchmark
generated   random worlds 101-150              random worlds 151-155     random worlds 156-160
China       city groups 1-2, first 62 days     group 3, later days       group 4, later days
US chain    spring                             summer                    autumn
"""
import json
import sys
from pathlib import Path

import numpy as np

TRUTH = 20


class Data:
    def __init__(self, folder, r9):
        self.folder = Path(folder)
        self.columns = json.loads((self.folder / "columns.json").read_text())
        self.inputs = self.columns[TRUTH:]
        cities = np.array(json.loads(Path(r9, "meta.json").read_text())["cities"])
        self.group = np.searchsorted(np.unique(cities), cities) % 4

    def read(self, name):
        return np.fromfile(self.folder / f"{name}.f32", np.float32).reshape(-1, len(self.columns))

    def part(self, stage):
        """{source: rows}"""
        c = self.columns.index("hour")
        if stage == "teach":
            gen, nets, season = [f"gen-{s}" for s in range(101, 151)], np.flatnonzero(self.group <= 1), "spring"
            time = lambda a: a[a[:, c] < 62 * 24]
        elif stage == "choose":
            gen, nets, season = [f"gen-{s}" for s in range(151, 156)], np.flatnonzero(self.group == 2), "summer"; bench = (3, 4, 5)
            time = lambda a: a[a[:, c] >= 62 * 24]
        else:
            gen, nets, season = [f"gen-{s}" for s in range(156, 161)], np.flatnonzero(self.group == 3), "autumn"; bench = (42, 1, 2)
            time = lambda a: a[a[:, c] >= 62 * 24]
        more = {} if stage == "teach" else {"benchmark": np.concatenate([self.read(f"plain-{s}") for s in bench])}
        return {**more, "generated": np.concatenate([self.read(g) for g in gen]),
                "China": np.concatenate([time(self.read(f"china-{n}")) for n in nets]), "US chain": self.read(f"us-{season}")}

    def col(self, a, name): return a[:, self.columns.index(name)]
    def x(self, a, names=None): return a[:, [self.columns.index(n) for n in (names or self.inputs)]]

    def teach(self, target, per=60000, seed=0):
        """Every source gets the same say."""
        rng, X, y, w = np.random.default_rng(seed), [], [], []
        for name, a in self.part("teach").items():
            if len(a) > per: a = a[rng.permutation(len(a))[:per]]
            X.append(self.x(a)); y.append(self.col(a, target) > 0); w.append(np.full(len(a), 1 / len(a)))
        w = np.concatenate(w)
        return np.concatenate(X), np.concatenate(y).astype(int), w * len(w) / w.sum()


def pr(truth, flag):
    tp = (truth & flag).sum(); p, r = tp / max(flag.sum(), 1), tp / max(truth.sum(), 1)
    return p, r, 2 * p * r / max(p + r, 1e-9)


def best_cut(sets, grid=np.arange(.05, .96, .01)):
    """The one cut-off with the best average F1 over the sources."""
    f = [np.mean([pr(t, s >= c)[2] for t, s in sets]) for c in grid]
    return grid[int(np.argmax(f))]
