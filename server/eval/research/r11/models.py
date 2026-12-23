"""Round 11, step 2: model types for "surging now" and "surge in the next 3 hours", on the choosing set.

    python r11/models.py <r11 folder> <r9 folder> <surgeNow|surgeSoon> [names]
"""
import sys
import time

import lightgbm as lgb
import numpy as np
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import QuantileTransformer

from common import Data, best_cut, pr

P = dict(objective="binary", learning_rate=.05, min_child_samples=100, reg_lambda=5, subsample=.8, subsample_freq=1, colsample_bytree=.7, n_jobs=3, verbose=-1)
MODELS = {
    "Boosting, 150 trees of 15 leaves": lambda: lgb.LGBMClassifier(n_estimators=150, num_leaves=15, **P),
    "Boosting, 300 trees of 8 leaves": lambda: lgb.LGBMClassifier(n_estimators=300, num_leaves=8, **P),
    "Boosting, 400 trees of 31 leaves": lambda: lgb.LGBMClassifier(n_estimators=400, num_leaves=31, **P),
    "Boosting (scikit-learn)": lambda: HistGradientBoostingClassifier(max_iter=200, learning_rate=.05, max_leaf_nodes=15, min_samples_leaf=100, l2_regularization=5),
    "Random forest": lambda: RandomForestClassifier(200, min_samples_leaf=20, max_features=.4, n_jobs=3),
    "Extra trees": lambda: ExtraTreesClassifier(200, min_samples_leaf=20, max_features=.5, n_jobs=3),
    "Neural network": lambda: make_pipeline(QuantileTransformer(output_distribution="normal", subsample=20000), MLPClassifier((48, 24), alpha=1e-3, early_stopping=True, max_iter=40, batch_size=512)),
    "Logistic regression": lambda: make_pipeline(QuantileTransformer(output_distribution="normal", subsample=20000), LogisticRegression(C=.3, max_iter=400)),
}


def weigh(X, y, w, seed=0):
    """For models that take no weights: draw rows by weight."""
    i = np.random.default_rng(seed).choice(len(y), len(y), p=w / w.sum()); return X[i], y[i]


if __name__ == "__main__":
    folder, r9, target = sys.argv[1:4]
    d = Data(folder, r9); X, y, w = d.teach(target, 40000); test = d.part("choose")
    truth = {k: d.col(a, target) > 0 for k, a in test.items()}
    line = lambda name, flags, ap: print(f"{name:34s}" + "".join(f" | P {p:5.1%} R {r:5.1%} F1 {f:5.1%}" + (f" AP {ap[k]:.3f}" if ap else "         ") for k in test for p, r, f in [pr(truth[k], flags[k])]), flush=True)
    if len(sys.argv) < 5: print(target, "|", " | ".join(f"{k} {len(a):,} hours, {truth[k].mean():.1%} surging" for k, a in test.items())); line("Today's rule", {k: d.col(a, "rule") > 0 for k, a in test.items()}, None)
    for name, make in MODELS.items():
        if len(sys.argv) > 4 and name not in sys.argv[4:]: continue
        np.random.seed(1); t = time.time(); m = make() # the same start every time
        if name in ("Neural network",): m.fit(*weigh(X, y, w))
        elif name == "Logistic regression": m.fit(X, y, logisticregression__sample_weight=w)
        else: m.fit(X, y, sample_weight=w)
        score = {k: m.predict_proba(d.x(a))[:, 1] for k, a in test.items()}
        cut = best_cut([(truth[k], score[k]) for k in test])
        line(name, {k: s >= cut for k, s in score.items()}, {k: average_precision_score(truth[k], s) for k, s in score.items()})
