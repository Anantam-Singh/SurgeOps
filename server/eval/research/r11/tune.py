"""Round 11, step 3: how much is left for "surging now", and which inputs matter. Choosing set only.

    python r11/tune.py <r11 folder> <r9 folder> <variant>
"""
import sys

import lightgbm as lgb
import numpy as np
from sklearn.metrics import average_precision_score

from common import Data, pr

P = dict(objective="binary", learning_rate=.05, min_child_samples=100, reg_lambda=5, subsample=.8, subsample_freq=1, colsample_bytree=.7, n_jobs=3, verbose=-1)
folder, r9, variant = sys.argv[1:4]
d = Data(folder, r9); per, trees, leaves, drop, extra = 60000, 250, 15, [], []
if variant == "more data": per = 200000
if variant == "bigger": per, trees, leaves = 200000, 500, 31
if variant == "without network": drop = ["networkZ", "networkRatio"]
if variant == "without store and network": drop = ["networkZ", "networkRatio", "storeZ", "storeRatio"]
if variant == "without calendar": drop = ["festivalNow", "festivalSoon", "weather"]
if variant == "knows the true normal": extra = ["true0", "true1", "true2"]
d.inputs = [c for c in d.inputs if c not in drop] + extra
X, y, w = d.teach("surgeNow", per); test = d.part("choose")
def full(X):  # with the truth: the same readings again, against it
    if not extra: return X
    t = X[:, -3:]; s = [X[:, d.inputs.index("soldNow")]]; r = X[:, d.inputs.index("lumpiness")]
    n = X[:, d.inputs.index("normalNow")]; z1 = X[:, d.inputs.index("z1")] * np.sqrt(r * np.maximum(n, .5))
    return np.column_stack([X, (s[0] - t[:, 0]) / np.sqrt(np.maximum(t[:, 0], .5)), (s[0] + 1) / (t[:, 0] + 1), z1])
m = lgb.LGBMClassifier(n_estimators=trees, num_leaves=leaves, **P).fit(full(X), y, sample_weight=w)
out = []
for k, a in test.items():
    t, s, rule = d.col(a, "surgeNow") > 0, m.predict_proba(full(d.x(a)))[:, 1], d.col(a, "rule") > 0
    p0, r0, _ = pr(t, rule); cut = np.sort(s[t])[::-1][int(round(r0 * t.sum())) - 1]
    out.append(f"{k} AP {average_precision_score(t, s):.3f}, at the rule's recall {r0:.1%}: precision {p0:.1%} -> {pr(t, s >= cut)[0]:.1%}")
print(f"{variant:26s}| " + " | ".join(out))
if variant == "as is": print("   inputs:", ", ".join(f"{d.inputs[i]} {v:.0%}" for v, i in sorted(zip(m.booster_.feature_importance("gain") / m.booster_.feature_importance("gain").sum(), range(len(d.inputs))), reverse=True)[:12]))
