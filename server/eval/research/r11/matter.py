"""Round 11, step 6: surges big enough to empty a shelf count for more. Choosing set only, festival hours left out.

    python r11/matter.py <r11 folder> <r9 folder> <power of the weight>
"""
import sys

import lightgbm as lgb
import numpy as np

from common import Data, pr
from size import params

folder, r9, power = sys.argv[1], sys.argv[2], float(sys.argv[3])
d = Data(folder, r9); test = {k: a[d.col(a, "festival") == 0] for k, a in d.part("choose").items()}
X, y, w = d.teach("surgeNow", 200000); n = X[:, d.inputs.index("normalNow")]
w = w * np.clip(n, .3, 60) ** power
m = lgb.LGBMClassifier(**params(d.inputs, 250, 15, .06, True)).fit(X, y, sample_weight=w * len(w) / w.sum())


def read(a, flag):
    t = d.col(a, "surgeNow") > 0; extra = (d.col(a, "multiplier") - 1) * d.col(a, "true0"); big = t & (extra >= 5)
    p, r, _ = pr(t, flag)
    return p, r, (flag & big).sum() / big.sum(), (extra * (t & flag)).sum() / (extra * t).sum()


s = {k: m.predict_proba(d.x(a))[:, 1] for k, a in test.items()}
fmt = lambda v: "P%3.0f R%3.0f big%3.0f units%3.0f" % tuple(100 * x for x in v)
rows = [("rule", {k: d.col(a, "rule") > 0 for k, a in test.items()})]
for c in (.1, .15, .2, .25, .3): rows.append((f"{c:.2f}", {k: s[k] >= c for k in test}))
for lo, hi, at in ((.08, .2, 4), (.1, .25, 4), (.1, .3, 4), (.15, .3, 4)):
    rows.append((f"{hi} or {lo} if {at}+ extra", {k: (s[k] >= hi) | ((s[k] >= lo) & (d.col(a, "soldNow") - d.col(a, "normalNow") >= at)) for k, a in test.items()}))
print(f"--- weight {power}\n{'':22s}" + " | ".join(f"{k:28s}" for k in test))
for name, f in rows: print(f"{name:22s}" + " | ".join(fmt(read(a, f[k])) for k, a in test.items()))
