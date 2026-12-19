"""Recency half-life and booster settings for the ratio model, on practice worlds and your orders."""
import sys, os, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from ratio import base
from sklearn.ensemble import HistGradientBoostingRegressor
from joblib import Parallel, delayed
import dblab

def fit_pred(tr, te, half=5, abs_kw={}, poi_kw={}, w=0.5):
    sw = lab.recency(tr, half) if half else np.ones(len(tr)); b = base(tr); y = tr.label.to_numpy(float)
    X = tr[lab.F14].to_numpy(float); Xt = te[lab.F14].to_numpy(float); bt = base(te)
    h = HistGradientBoostingRegressor(**{**lab.ABS, **abs_kw}).fit(X, y / b, sample_weight=sw * b)
    p = HistGradientBoostingRegressor(**{**lab.POI, **poi_kw}).fit(X, y / b, sample_weight=sw * b)
    g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), y, sample_weight=sw)
    med, sur, glm = np.maximum(0, h.predict(Xt) * bt), np.maximum(0, p.predict(Xt) * bt), np.maximum(0, g.predict(lab.glm_design(te)))
    return np.where(te.recentVsProfile.to_numpy(float) >= 1.5, sur, w * med + (1 - w) * glm)

def synth(seed, kw):
    return [(te, fit_pred(tr, te, **kw)) for _, tr, te in lab.folds(seed)]

variants = {
    "half-life 5 d (v7)": {},
    "half-life 3 d": {"half": 3},
    "half-life 10 d": {"half": 10},
    "no recency weighting": {"half": None},
    "min leaf 40": {"abs_kw": {"min_samples_leaf": 40}, "poi_kw": {"min_samples_leaf": 40}},
    "min leaf 40, 600/300 trees": {"abs_kw": {"min_samples_leaf": 40, "max_iter": 600}, "poi_kw": {"min_samples_leaf": 40, "max_iter": 300}},
    "surge booster 300 trees": {"poi_kw": {"max_iter": 300}},
    "blend 60/40": {"w": 0.6},
}
if __name__ == "__main__":
    out = {}
    for name, kw in variants.items():
        parts = [x for xs in Parallel(n_jobs=5)(delayed(synth)(s, kw) for s in "s1,s2,s3,s4,s5".split(",")) for x in xs]
        te = pd.concat([t for t, _ in parts]); p = np.concatenate([q for _, q in parts])
        rs = score(te, p); rd = dblab.acc(fit_pred(dblab.tr, dblab.te, **kw))
        out[name] = {"synth": rs, "db": rd}
        print(f"{name:<30} practice {rs['acc']*100:.2f} (surge MAE {rs['surgeMae']:.2f}, bias {rs['surgeBias']:+.2f})  your orders {rd*100:.2f}", flush=True)
    json.dump(out, open(res_path(f"settings.json"), "w"), default=float)
