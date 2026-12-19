import os, sys, json
os.environ["LAB_DATA"] = "dv/" + sys.argv[1]
import numpy as np
import lab
from lab import V5, run, score, fmt
seeds = sys.argv[2].split(",")
out = {}
def mk(params, w=0.5, only=None):
    class M(V5): pass
    def fit(self, tr, _p=params):
        old = dict(lab.ABS); lab.ABS.update(_p)
        try: return V5.fit(self, tr)
        finally: lab.ABS.clear(); lab.ABS.update(old)
    M.fit = fit; M.w = w if only is None else (1.0 if only == "gbm" else 0.0)
    return M
grid = [("v6 as is", {}, .5, None), ("boosting half only", {}, .5, "gbm"), ("GLM half only", {}, .5, "glm"),
        ("lr .05", {"learning_rate": .05}, .5, None), ("leaves 15", {"max_leaf_nodes": 15}, .5, None),
        ("trees 600", {"max_iter": 600}, .5, None), ("trees 250", {"max_iter": 250}, .5, None),
        ("min leaf 40", {"min_samples_leaf": 40}, .5, None), ("min leaf 10", {"min_samples_leaf": 10}, .5, None)]
for name, p, w, only in grid:
    te, pr = run(mk(p, w, only), seeds)
    out[name] = score(te, pr)
    print(f"{name:<22} {fmt(out[name])}", flush=True)
json.dump(out, open(f"results/v6/gbm_{sys.argv[1]}_{'-'.join(seeds)}.json", "w"), default=float, indent=1)
