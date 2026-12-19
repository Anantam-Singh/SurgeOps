"""Round 4: over/under-fitting of gradient boosting. One fit per (config, fold) with up to
1000 trees; staged predictions give train AND test error after every tree, so we see where
extra trees stop helping (under-fit -> good fit -> over-fit) and pick the best size."""
import itertools, json, os, sys
import numpy as np
from joblib import Parallel, delayed
from sklearn.ensemble import HistGradientBoostingRegressor
from common import folds, FEATS, TUNE_SEEDS
from models import PROFILE_FLOOR

LOSS = sys.argv[1] if len(sys.argv) > 1 else "absolute_error"   # or "offset_poisson"
MAX_IT = 1000
CHECK = [5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 400, 500, 700, 1000]
grid = list(itertools.product([0.03, 0.1], [4, 8, 15, 31], [20, 50, 100]))


def curve(cfg, data):
    lr, leaves, min_leaf = cfg
    tot = {"testAbs": np.zeros(len(CHECK)), "trainAbs": np.zeros(len(CHECK)), "testN": 0, "trainN": 0, "testY": 0, "trainY": 0}
    for origin, tr, te in folds(data):
        est = HistGradientBoostingRegressor(loss="poisson" if LOSS == "offset_poisson" else LOSS, max_iter=MAX_IT,
                                            learning_rate=lr, max_leaf_nodes=leaves, min_samples_leaf=min_leaf,
                                            l2_regularization=1.0, early_stopping=False, random_state=0)
        Xtr, Xte = tr[FEATS].to_numpy(float), te[FEATS].to_numpy(float)
        ytr, yte = tr.label.to_numpy(float), te.label.to_numpy(float)
        if LOSS == "offset_poisson":
            wtr = np.maximum(tr.profileDemand.to_numpy(float), PROFILE_FLOOR)
            wte = np.maximum(te.profileDemand.to_numpy(float), PROFILE_FLOOR)
            est.fit(Xtr, ytr / wtr, sample_weight=wtr)
        else:
            wtr = wte = 1.0
            est.fit(Xtr, ytr)
        for split, X, y, w in (("test", Xte, yte, wte), ("train", Xtr, ytr, wtr)):
            for i, p in enumerate(est.staged_predict(X), start=1):
                if i in CHECK:
                    tot[f"{split}Abs"][CHECK.index(i)] += np.abs(np.maximum(0, np.round(p * w)) - y).sum()
            tot[f"{split}N"] += len(y); tot[f"{split}Y"] += y.sum()
    return cfg, data, tot


jobs = Parallel(n_jobs=10)(delayed(curve)(c, f"s{s}") for c in grid for s in TUNE_SEEDS)
out = []
for cfg in grid:
    mine = [t for c, d, t in jobs if c == cfg]
    test = sum(t["testAbs"] for t in mine) / sum(t["testN"] for t in mine)
    train = sum(t["trainAbs"] for t in mine) / sum(t["trainN"] for t in mine)
    acc = 1 - sum(t["testAbs"] for t in mine) / sum(t["testY"] for t in mine)
    best = int(np.argmin(test))
    out.append({"lr": cfg[0], "leaves": cfg[1], "minLeaf": cfg[2], "check": CHECK, "testMae": test.tolist(),
                "trainMae": train.tolist(), "testAcc": acc.tolist(), "bestIter": CHECK[best], "bestMae": float(test[best]),
                "bestAcc": float(acc[best]), "trainMaeAtBest": float(train[best])})
out.sort(key=lambda r: r["bestMae"])
for r in out[:12]:
    print(f"lr {r['lr']:<5} leaves {r['leaves']:>2} minLeaf {r['minLeaf']:>3}: best {r['bestMae']:.3f} (acc {r['bestAcc']:.3f}) at {r['bestIter']:>4} trees, train {r['trainMaeAtBest']:.3f}; at 1000 trees test {r['testMae'][-1]:.3f} train {r['trainMae'][-1]:.3f}")
os.makedirs("results", exist_ok=True)
json.dump(out, open(f"results/bench4_{LOSS}.json", "w"), indent=1)
