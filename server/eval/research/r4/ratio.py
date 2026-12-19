"""Ratio target: boosters predict y / profile (weighted by profile) instead of y."""
import os, sys, json; sys.path.insert(0, os.path.dirname(__file__))
from common4 import *
from sklearn.ensemble import HistGradientBoostingRegressor
from scipy.stats import poisson
ABS, POI = lab.ABS, lab.POI

def base(d):
    return np.maximum(d.profileDemand.to_numpy(float), 0.25)

class R(V7):
    abs_ratio = True; poi_ratio = True; extra = (); w_glm = None
    def X(self, d):
        X = d[self.feats].to_numpy(float)
        if self.extra:
            X = np.column_stack([X] + [f(d) for f in self.extra])
        return X
    def fit(self, tr):
        sw = lab.recency(tr); X = self.X(tr); b = base(tr); y = tr.label.to_numpy(float)
        if self.abs_ratio: self.h = HistGradientBoostingRegressor(**ABS).fit(X, y / b, sample_weight=sw * b)
        else: self.h = HistGradientBoostingRegressor(**ABS).fit(X, y, sample_weight=sw)
        if self.poi_ratio: self.p = HistGradientBoostingRegressor(**POI).fit(X, y / b, sample_weight=sw * b)
        else: self.p = HistGradientBoostingRegressor(**POI).fit(X, y, sample_weight=sw)
        self.g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), y, sample_weight=sw)
        return self
    def parts(self, te):
        X = self.X(te); b = base(te)
        med = self.h.predict(X) * (b if self.abs_ratio else 1)
        sur = self.p.predict(X) * (b if self.poi_ratio else 1)
        boost = np.where(te.recentVsProfile.to_numpy(float) >= self.switch, sur, med)
        return np.maximum(0, boost), np.maximum(0, self.g.predict(lab.glm_design(te)))

def mk(**kw):
    return type("M", (R,), kw)

if __name__ == "__main__":
    variants = {
        "v7": V7,
        "abs ratio only": mk(poi_ratio=False),
        "surge ratio only": mk(abs_ratio=False),
        "both ratio": mk(),
    }
    seeds = sys.argv[1].split(",") if len(sys.argv) > 1 else "s1,s2,s3,s4,s5".split(",")
    out = {}
    for name, M in variants.items():
        te, p = run(M, seeds)
        r = score(te, p); out[name] = r
        print(f"{name:<22} {fmt(r)}", flush=True)
        if name in ("v7", "both ratio"): decompose(te, p, name)
    json.dump(out, open(res_path(f"ratio_{os.path.basename(os.environ['LAB_DATA'])}.json"), "w"), default=float)
