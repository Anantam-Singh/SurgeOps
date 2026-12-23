"""Round 11, step 4: size of the "surging now" model, and its cut-off. Choosing set only.

    python r11/size.py <r11 folder> <r9 folder> <trees> <leaves> <rate> [mono] [curve]
"""
import sys

import lightgbm as lgb
import numpy as np
from sklearn.metrics import average_precision_score

from common import Data, pr

UP = {"soldNow", "ratioNow", "ratio3h", "zNow", "z2h", "z3h"}
def params(inputs, trees, leaves, rate, mono=True, jobs=3):
    return dict(objective="binary", n_estimators=trees, num_leaves=leaves, learning_rate=rate, min_child_samples=100, reg_lambda=5, subsample=.8, subsample_freq=1, colsample_bytree=.7,
                n_jobs=jobs, verbose=-1, seed=0, **(dict(monotone_constraints=[int(c in UP) for c in inputs]) if mono else {}))

if __name__ == "__main__":
    folder, r9, trees, leaves, rate = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), float(sys.argv[5])
    d = Data(folder, r9); X, y, w = d.teach("surgeNow", 200000); test = d.part("choose")
    m = lgb.LGBMClassifier(**params(d.inputs, trees, leaves, rate, "mono" in sys.argv)).fit(X, y, sample_weight=w)
    sets = {k: (d.col(a, "surgeNow") > 0, m.predict_proba(d.x(a))[:, 1], d.col(a, "rule") > 0) for k, a in test.items()}
    print(f"{trees}x{leaves} {rate} {'mono' if 'mono' in sys.argv else '    '}| " + " | ".join(f"{k} {average_precision_score(t, s):.3f}" for k, (t, s, _) in sets.items()))
    if "curve" in sys.argv:
        print("rule       | " + " | ".join("P %4.0f%% R %3.0f%% F1 %3.0f%%" % tuple(100 * v for v in pr(t, r)) for t, s, r in sets.values()))
        for c in np.arange(.1, .75, .05): print(f"cut {c:.2f}   | " + " | ".join("P %4.0f%% R %3.0f%% F1 %3.0f%%" % tuple(100 * v for v in pr(t, s >= c)) for t, s, r in sets.values()))
