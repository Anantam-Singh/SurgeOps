"""Round 10, step 2: which inputs, size and mix (looks at `choose` only, or `confirm` when named).

    python r10/choose.py <r9 folder> <r10 folder> [confirm] [only these variants...]
"""
import sys

import numpy as np
from joblib import Parallel, delayed
from sklearn.ensemble import ExtraTreesRegressor

from common import HISTORY, MORE, load, matrix, splits, teach, use, join

d = load(sys.argv[1], sys.argv[2]); stage = "confirm" if "confirm" in sys.argv else "choose"; only = [a for a in sys.argv[3:] if a != "confirm"]
S = splits(d, stage); ALL = HISTORY + MORE
SMALL = ["logB", "weekend", "ahead", "a1", "e2", "e5", "med7", "ownDay", "same", "s1", "n1", "n2", "sd14", "catDay"]
SIZE = ["logStore", "share", "days"]  # these can tell the model which shop it is
boost = lambda cols, **kw: (lambda cn, u, t: teach(cn, u, cols, **kw).predict(matrix(t, cols)))
bag = lambda cols, n, **kw: (lambda cn, u, t: np.mean([teach(cn, u, cols, seed=s, **kw).predict(matrix(t, cols)) for s in range(n)], 0))
def trees(cols):
    def f(cn, u, t):
        a = join(cn, u); w = np.concatenate([cn["b"] / cn["b"].sum(), u["b"] / u["b"].sum()])
        return ExtraTreesRegressor(150, min_samples_leaf=20, max_features=.5, n_jobs=4, random_state=0).fit(matrix(a, cols), (a["y"] / a["b"]).clip(0, 5), sample_weight=w * len(w)).predict(matrix(t, cols))
    return f
mix = lambda *fs: (lambda *a: np.mean([f(*a) for f in fs], 0))
V = {
    "v12 (live now)": boost(HISTORY),
    "v12, 300 trees x 12": boost(HISTORY, rounds=300, num_leaves=12),
    "more inputs": boost(ALL),
    "more inputs, 300 x 6": boost(ALL, rounds=300),
    "more inputs, 300 x 12": boost(ALL, rounds=300, num_leaves=12),
    "more inputs, 400 x 12, slow": boost(ALL, rounds=500, num_leaves=12, learning_rate=.02, feature_fraction=.5),
    "more inputs, 300 x 31": boost(ALL, rounds=300, num_leaves=31),
    "new inputs only": boost(["logB", "weekend", "ahead"] + MORE, rounds=300),
    "short list": boost(SMALL, rounds=300),
    "more inputs, huber": boost(ALL, rounds=300, objective="huber", alpha=.3),
    "more inputs, squared": boost(ALL, rounds=300, objective="l2"),
    "5 bags of 300 x 6": bag(ALL, 5, rounds=300, feature_fraction=.5, bagging_fraction=.6),
    "extra trees, more inputs": trees(ALL),
    "absolute + squared": mix(boost(ALL, rounds=300), boost(ALL, rounds=300, objective="l2")),
    "absolute + extra trees": mix(boost(ALL, rounds=300), trees(ALL)),
    "without shop size": boost([c for c in ALL if c not in SIZE], rounds=300),
    "+ shop size only": boost(HISTORY + SIZE, rounds=300),
    "+ weekday habits": boost(HISTORY + ["ownDay", "storeDay", "catDay", "same", "sameMed"], rounds=300),
    "+ smoothed level": boost(HISTORY + ["a1", "a2", "e2", "e5", "med7", "med14", "trend"], rounds=300),
    "+ spread": boost(HISTORY + ["sd14", "zero14", "max14"], rounds=300),
    "+ shop and chain, smoothed": boost(HISTORY + ["s1", "s2", "n1", "n2"], rounds=300),
    "v12 + more inputs": mix(boost(HISTORY), boost(ALL, rounds=300)),
    "v12 + without shop size": mix(boost(HISTORY), boost([c for c in ALL if c not in SIZE], rounds=300)),
}
if only: V = {k: v for k, v in V.items() if k in only or k.startswith("v12 (")}
names = list(dict.fromkeys(s[0] for s in S))
preds = dict(zip([(k, i) for k in V for i in range(len(S))], Parallel(n_jobs=3, prefer="threads")(delayed(V[k])(*S[i][1:]) for k in V for i in range(len(S)))))
def error(p, t): return np.abs(np.round(p) - t["y"])
def groups(t, n): return t["net"] if n == "China" else t["t"] // 7
print(stage, "- accuracy, and change in error against v12\n" + " " * 32 + "".join(f"{n:>26}" for n in names) + "   mean change")
base = [error(use(preds[("v12 (live now)", i)], S[i][3]), S[i][3]) for i in range(len(S))]
def line(k, errs):
    s, ch = "", []
    for n in names:
        ix = [i for i in range(len(S)) if S[i][0] == n]; e = np.concatenate([errs[i] for i in ix]); y = np.concatenate([S[i][3]["y"] for i in ix]); b = np.concatenate([base[i] for i in ix]); g = np.concatenate([groups(S[i][3], n) for i in ix])
        won = np.mean([(e - b)[g == q].sum() < 0 for q in np.unique(g)]); ch.append(e.sum() / b.sum() - 1); s += f"{1 - e.sum() / y.sum():>11.2%} {ch[-1]:+6.2%} {won:>4.0%}up"
    print(f"{k:<32}{s}   {np.mean(ch):+.2%}", flush=True)
line("plain formula", [error(s[3]["app"], s[3]) for s in S])
for k in V: line(k, [error(use(preds[(k, i)], S[i][3]), S[i][3]) for i in range(len(S))])
if not only: np.savez(f"{sys.argv[2]}/{stage}.npz", **{f"{k}|{i}": p for (k, i), p in preds.items()})
