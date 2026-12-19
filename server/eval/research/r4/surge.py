"""Surge-hour forecaster variants on top of the ratio-target model."""
import os, sys, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from ratio import R, base
from sklearn.ensemble import HistGradientBoostingRegressor
ABS, POI = lab.ABS, lab.POI

class S(R):
    s_loss = "poisson"; s_min = None; s_feats_extra = (); s_params = {}
    def fit(self, tr):
        super().fit(tr)
        sw = lab.recency(tr); b = base(tr); y = tr.label.to_numpy(float)
        Xs = self.Xs(tr)
        m = np.ones(len(tr), bool) if self.s_min is None else (tr.recentVsProfile.to_numpy(float) >= self.s_min)
        params = dict(ABS if self.s_loss != "poisson" else POI); params.update(loss=self.s_loss if self.s_loss != "quantile" else "quantile", **self.s_params)
        self.p = HistGradientBoostingRegressor(**params).fit(Xs[m], (y / b)[m], sample_weight=(sw * b)[m])
        return self
    def Xs(self, d):
        X = self.X(d)
        return np.column_stack([X] + [f(d) for f in self.s_feats_extra]) if self.s_feats_extra else X
    def parts(self, te):
        X = self.X(te); b = base(te)
        med = self.h.predict(X) * b
        sur = self.p.predict(self.Xs(te)) * b
        boost = np.where(te.recentVsProfile.to_numpy(float) >= self.switch, sur, med)
        return np.maximum(0, boost), np.maximum(0, self.g.predict(lab.glm_design(te)))

def mk(**kw): return type("M", (S,), kw)
runLen = lambda d: d.runLen.to_numpy(float)
zlast = lambda d: ((d.recentVelocity - d.recentVelocity / d.recentVsProfile.replace(0, np.nan)) / np.sqrt(np.maximum(d.recentVelocity / d.recentVsProfile.replace(0, np.nan), 0.25))).fillna(0).to_numpy(float)
variants = {
    "both ratio (poisson surge)": mk(),
    "surge abs, all rows": mk(s_loss="absolute_error"),
    "surge abs, rows>=1.3": mk(s_loss="absolute_error", s_min=1.3),
    "surge poisson, rows>=1.3": mk(s_min=1.3),
    "surge abs, rows>=1.3 +runLen,z": mk(s_loss="absolute_error", s_min=1.3, s_feats_extra=(runLen, zlast)),
    "surge q0.6, rows>=1.3": mk(s_loss="quantile", s_min=1.3, s_params=dict(quantile=0.6)),
}
if __name__ == "__main__":
    seeds = sys.argv[1].split(",") if len(sys.argv) > 1 else "s1,s2,s3,s4,s5".split(",")
    only = sys.argv[2].split("|") if len(sys.argv) > 2 else list(variants)
    out = {}
    for name in only:
        te, p = run(variants[name], seeds)
        r = score(te, p); out[name] = r
        print(f"{name:<34} {fmt(r)}", flush=True)
        g = decompose(te, p, name) if "-v" in sys.argv else None
    json.dump(out, open(res_path(f"surge_{'-'.join(seeds)}.json"), "w"), default=float)
