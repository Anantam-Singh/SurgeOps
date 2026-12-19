"""Your orders: which booster gains from the multiple-of-normal target (lab twin of the JS hold-out)."""
import os, sys, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dblab import *
mu, su, gu = fit_parts(tr, te, False)
mr, sr, gr = fit_parts(tr, te, True)
res = {}
for name, (m, s) in {"v7": (mu, su), "abs ratio only": (mr, su), "surge ratio only": (mu, sr), "both ratio": (mr, sr)}.items():
    res[name] = acc(blend(m, s, gu, te))
    print(f"{name:<18} your orders {res[name]*100:.2f}")
res["profile calm"] = acc(blend(mr, sr, gr, te, 0, wp=1))
json.dump(res, open(res_path("db_split.json"), "w"))
