"""Round 11, step 5: teach the shipped models, confirm them once, write them for the app.

    python r11/final.py <r11 folder> <r9 folder> [ship]

now       chance that a store is surging in a category (0-1)
ahead3/12/24   units to expect over the next hours, as a multiple of what is usual for them
"""
import json
import sys
from pathlib import Path

import lightgbm as lgb
import numpy as np
from sklearn.metrics import average_precision_score, roc_auc_score

from common import Data, pr
from size import params

CUT, SURE = .20, .50  # shown in the first check; the app uses ALERT
ALERT = {"alertAt": .25, "bigAt": .10, "bigUnits": 4, "sureAt": SURE}  # chosen with matter.py
AHEAD = {3: ("soldSoon", "usualSoon"), 12: ("sold12", "usual12"), 24: ("sold24", "usual24")}
AHEAD_INPUTS = ["normalNow", "ratioNow", "ratio1", "ratio2", "ratio3h", "zNow", "z2h", "z3h", "run", "normalSoon", "lumpiness", "yesterday", "lastWeek", "today", "storeRatio", "networkRatio", "festivalNow", "festivalSoon"]


def export(model, columns, loss):
    trees = []
    for info in model.dump_model()["tree_info"]:
        nodes = []
        def add(n):
            k = len(nodes); nodes.append(None)
            if "leaf_value" in n: nodes[k] = {"value": float(f"{n['leaf_value']:.5g}")}
            else:
                assert n["decision_type"] == "<="
                left = add(n["left_child"]); right = add(n["right_child"])
                nodes[k] = {"feature": columns[n["split_feature"]], "threshold": float(f"{n['threshold']:.7g}"), "left": left, "right": right}
            return k
        add(info["tree_structure"]); trees.append(nodes)
    return {"options": {"loss": loss}, "baseline": 0, "trees": trees, "gains": []}


def usual(d, a, hours):
    """What the app itself would call usual for the coming hours: known for 3; for longer, hindsight scaled to the app's level."""
    u = d.col(a, AHEAD[hours][1]).astype(float)
    return u if hours == 3 else u * np.clip((d.col(a, "normalSoon") + 1) / (d.col(a, "usualSoon") + 1), .5, 2)


if __name__ == "__main__":
    folder, r9 = sys.argv[1:3]; d = Data(folder, r9)
    X, y, w = d.teach("surgeNow", 200000)
    now = lgb.LGBMClassifier(**params(d.inputs, 250, 15, .06, True, 6)).fit(X, y, sample_weight=w)
    test = d.part("confirm")
    print("SURGING NOW, unseen shops and weeks (cut-off %.0f%%; in brackets %.0f%%)" % (CUT * 100, SURE * 100))
    for k, a in test.items():
        t, s, r = d.col(a, "surgeNow") > 0, now.predict_proba(d.x(a))[:, 1], d.col(a, "rule") > 0; f = s >= CUT
        pct = lambda v: "P %.1f%% R %.1f%% F1 %.1f%%" % tuple(100 * x for x in v)
        print(f"{k:10s} {len(a):7,} hours, {t.mean():.1%} surging | rule {pct(pr(t, r))} acc {(r == t).mean():.1%} | model {pct(pr(t, f))} acc {(f == t).mean():.1%} AUC {roc_auc_score(t, s):.3f} | sure: {pct(pr(t, s >= SURE))}")
        m = d.col(a, "multiplier"); e = d.col(a, "event"); st, ca = d.col(a, "store"), d.col(a, "category")
        size = " ".join(f"{n}: {r[t & q].mean():.0%}->{f[t & q].mean():.0%}" for n, q in (("1.5-2x", m < 2), ("2-3x", (m >= 2) & (m < 3)), ("3x+", m >= 3)))
        big = t & ((m - 1) * d.col(a, "true0") >= 5)
        net = np.cumsum(np.r_[0, (np.diff(d.col(a, "hour")) < 0) & (np.diff(st) != 0)]); key = np.char.add(np.char.add(net.astype(str), "|"), np.char.add((st * 100 + ca).astype(int).astype(str), np.char.add("|", e.astype(int).astype(str))))
        q = t & (e > 0); ids, inv = np.unique(key[q], return_inverse=True); hit = lambda v: (np.bincount(inv, v[q]) > 0).mean()
        print(f"{'':10s} recall by size {size} | extra 5+ units an hour: {r[big].mean():.0%}->{f[big].mean():.0%} | surges noticed at some point {hit(r):.0%}->{hit(f):.0%}")

    models = {}
    print("\nUNITS IN THE COMING HOURS: average miss as a share of sales. After = hours flagged as surging")
    teach = d.part("teach"); rng = np.random.default_rng(1)
    for hours, (sold, _) in AHEAD.items():
        parts = []
        for a in teach.values():
            if len(a) > 120000: a = a[rng.permutation(len(a))[:120000]]
            b = np.maximum(d.col(a, "normalSoon") if hours == 3 else usual(d, a, hours), .5); parts.append((d.x(a, AHEAD_INPUTS), d.col(a, sold) / b, b / b.sum()))
        XX, yy, ww = (np.concatenate([p[i] for p in parts]) for i in range(3))
        m = lgb.train(dict(objective="poisson", learning_rate=.06, num_leaves=8, min_child_samples=200, lambda_l2=5, bagging_fraction=.8, bagging_freq=1, feature_fraction=.7, num_threads=6, verbose=-1, seed=0, poisson_max_delta_step=.7),
                      lgb.Dataset(XX, np.clip(yy, 0, 12), weight=ww * len(ww) / ww.sum()), 120)
        models[hours] = m; out = []
        for k, a in test.items():
            b = np.maximum(d.col(a, "normalSoon") if hours == 3 else usual(d, a, hours), .5); act = d.col(a, sold).astype(float); s = now.predict_proba(d.x(a))[:, 1] >= CUT
            p = b * np.clip(m.predict(d.x(a, AHEAD_INPUTS)), .2, 8); wape = lambda q, i: np.abs(q[i] - act[i]).sum() / act[i].sum(); every = np.ones(len(a), bool)
            out.append(f"{k} {wape(b, every):.1%}->{wape(p, every):.1%} (after {wape(b, s):.1%}->{wape(p, s):.1%}, total {b[s].sum() / act[s].sum():.2f}->{p[s].sum() / act[s].sum():.2f})")
        print(f"next {hours:2d} h: usual -> model | " + " | ".join(out))

    if "ship" in sys.argv:
        out = {"source": "eval/research/r11/final.py; FreshRetailNet-50K (Dingdong-Inc, CC BY 4.0), Complete Journey (84.51) and generated shops, with known surges added",
               "inputs": d.inputs, **ALERT, "now": export(now.booster_, list(range(len(d.inputs))), "logistic"),
               "ahead": {str(h): export(m, [d.inputs.index(c) for c in AHEAD_INPUTS], "poisson") for h, m in models.items()}}
        path = Path(__file__).parents[3] / "src/engine/ml/surge-models.json"; path.write_text(json.dumps(out, separators=(",", ":")) + "\n")
        a = np.concatenate([v[:300] for v in test.values()]); X = d.x(a)
        Path(folder, "parity.json").write_text(json.dumps({"X": X.tolist(), "now": now.predict_proba(X)[:, 1].tolist(), "ahead": {str(h): m.predict(d.x(a, AHEAD_INPUTS)).tolist() for h, m in models.items()}}))
        print(path.name, f"{path.stat().st_size / 1024:.0f} KB")
