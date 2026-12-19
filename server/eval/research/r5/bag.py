"""Round 5: bagged boosters (average of K boosters, each on a random subsample of rows), practice worlds and your orders."""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "r4"))
from common4 import *
from ratio import base
from sklearn.ensemble import HistGradientBoostingRegressor
from joblib import Parallel, delayed
import dblab
OUT5 = os.path.join(RESEARCH, "results", "v9"); os.makedirs(OUT5, exist_ok=True)

def boosters(X, y, b, sw, kw, K, frac, seed=0):
    rng = np.random.default_rng(seed); ms = []
    for k in range(K):
        idx = np.arange(len(y)) if K == 1 else rng.choice(len(y), int(frac * len(y)), replace=False)
        ms.append(HistGradientBoostingRegressor(**{**kw, "random_state": k}).fit(X[idx], (y / b)[idx], sample_weight=(sw * b)[idx]))
    return ms

def fit_pred(tr, te, K=1, frac=0.8, which="both", w=0.5):
    sw = lab.recency(tr); b = base(tr); y = tr.label.to_numpy(float)
    X = tr[lab.F14].to_numpy(float); Xt = te[lab.F14].to_numpy(float); bt = base(te)
    hs = boosters(X, y, b, sw, lab.ABS, K if which in ("both", "median") else 1, frac)
    ps = boosters(X, y, b, sw, lab.POI, K if which in ("both", "surge") else 1, frac)
    g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), y, sample_weight=sw)
    med = np.maximum(0, np.mean([h.predict(Xt) for h in hs], 0) * bt)
    sur = np.maximum(0, np.mean([p.predict(Xt) for p in ps], 0) * bt)
    glm = np.maximum(0, g.predict(lab.glm_design(te)))
    return np.where(te.recentVsProfile.to_numpy(float) >= 1.5, sur, w * med + (1 - w) * glm)

def synth(seed, kw):
    return [(te, fit_pred(tr, te, **kw)) for _, tr, te in lab.folds(seed)]

variants = {
    "v8 (one booster each)": {},
    "bag 5 x 80%": {"K": 5, "frac": 0.8},
    "bag 10 x 70%": {"K": 10, "frac": 0.7},
    "bag 5 x 80%, median booster only": {"K": 5, "frac": 0.8, "which": "median"},
    "bag 5 x 50%": {"K": 5, "frac": 0.5},
}
if __name__ == "__main__":
    data = os.path.basename(os.environ["LAB_DATA"])
    only = sys.argv[1].split("|") if len(sys.argv) > 1 else list(variants)
    path = os.path.join(OUT5, f"bag_{data}.json")
    out = json.load(open(path)) if os.path.exists(path) else {}
    for name in only:
        kw = variants[name]
        parts = [x for xs in Parallel(n_jobs=5)(delayed(synth)(s, kw) for s in "s1,s2,s3,s4,s5".split(",")) for x in xs]
        te = pd.concat([t for t, _ in parts]); p = np.concatenate([q for _, q in parts])
        rs = score(te, p); rd = dblab.acc(fit_pred(dblab.tr, dblab.te, **kw))
        out[name] = {"synth": rs, "db": rd}
        print(f"{name:<34} practice {rs['acc']*100:.2f} (surge {rs['surgeMae']:.2f}, normal {rs['normalMae']:.2f})  your orders {rd*100:.2f}", flush=True)
        json.dump(out, open(path, "w"), default=float)
