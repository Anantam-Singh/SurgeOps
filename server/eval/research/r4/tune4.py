"""Ratio-target model: booster settings, then blend weight and surge switch (fit once, grid at predict time)."""
import os, sys, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from ratio import base
from sklearn.ensemble import HistGradientBoostingRegressor
from joblib import Parallel, delayed

def fit_parts(seed, abs_kw, poi_kw):
    out = []
    for _, tr, te in lab.folds(seed):
        sw = lab.recency(tr); X = tr[lab.F14].to_numpy(float); b = base(tr); y = tr.label.to_numpy(float)
        h = HistGradientBoostingRegressor(**{**lab.ABS, **abs_kw}).fit(X, y / b, sample_weight=sw * b)
        p = HistGradientBoostingRegressor(**{**lab.POI, **poi_kw}).fit(X, y / b, sample_weight=sw * b)
        g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), y, sample_weight=sw)
        Xt = te[lab.F14].to_numpy(float); bt = base(te)
        out.append((te, np.maximum(0, h.predict(Xt) * bt), np.maximum(0, p.predict(Xt) * bt), np.maximum(0, g.predict(lab.glm_design(te)))))
    return out

def combine(parts, w=0.5, switch=1.5, ws=1.0):
    te = pd.concat([x[0] for x in parts]); med, sur, glm = (np.concatenate([x[i] for x in parts]) for i in (1, 2, 3))
    s = te.recentVsProfile.to_numpy(float) >= switch
    pred = np.where(s, ws * sur + (1 - ws) * glm, w * med + (1 - w) * glm)
    return te, pred

if __name__ == "__main__":
    seeds = "s1,s2,s3,s4,s5".split(",")
    settings = {
        "lab default (8 leaves, lr .03, 400/150)": ({}, {}),
        "16 leaves": (dict(max_leaf_nodes=16), dict(max_leaf_nodes=16)),
        "lr .05": (dict(learning_rate=0.05), dict(learning_rate=0.05)),
        "600 / 300 trees": (dict(max_iter=600), dict(max_iter=300)),
        "min leaf 40": (dict(min_samples_leaf=40), dict(min_samples_leaf=40)),
        "min leaf 10": (dict(min_samples_leaf=10), dict(min_samples_leaf=10)),
    }
    only = sys.argv[1].split("|") if len(sys.argv) > 1 else list(settings)
    res = {}
    for name in only:
        a, p = settings[name]
        parts = [x for xs in Parallel(n_jobs=5)(delayed(fit_parts)(s, a, p) for s in seeds) for x in xs]
        grid = {}
        for w in (0.4, 0.5, 0.6, 0.7, 0.8):
            for sw in (1.3, 1.5, 1.75, 2.0):
                te, pred = combine(parts, w, sw)
                grid[f"w{w} s{sw}"] = score(te, pred)
        best = max(grid, key=lambda k: grid[k]["acc"])
        res[name] = {"grid": grid, "best": best}
        print(f"{name:<40} default(w.5 s1.5) {fmt(grid['w0.5 s1.5'])}\n{'':<40} best {best:<10} {fmt(grid[best])}", flush=True)
    json.dump(res, open(res_path(f"tune4_{len(only)}.json"), "w"), default=float)
