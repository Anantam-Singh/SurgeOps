"""Extra scale-free inputs for the ratio boosters, on practice worlds and on your orders."""
import sys, os, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from ratio import base
from sklearn.ensemble import HistGradientBoostingRegressor
from joblib import Parallel, delayed
import dblab

def cols(d, extra):
    b = base(d)
    X = [d[f].to_numpy(float) for f in lab.F14 if f not in extra.get("drop", ())]
    add = {"sameHourVsProfile": lambda: d.sameHourMedian.to_numpy(float) / b,
           "expectedVsProfile": lambda: d.expectedDemand.to_numpy(float) / b,
           "logProfile": lambda: np.log(b)}
    X += [add[k]() for k in extra.get("add", ())]
    return np.column_stack(X)

def fit_pred(tr, te, extra):
    sw = lab.recency(tr); b = base(tr); y = tr.label.to_numpy(float); X = cols(tr, extra); Xt = cols(te, extra); bt = base(te)
    h = HistGradientBoostingRegressor(**lab.ABS).fit(X, y / b, sample_weight=sw * b)
    p = HistGradientBoostingRegressor(**lab.POI).fit(X, y / b, sample_weight=sw * b)
    g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), y, sample_weight=sw)
    med, sur, glm = np.maximum(0, h.predict(Xt) * bt), np.maximum(0, p.predict(Xt) * bt), np.maximum(0, g.predict(lab.glm_design(te)))
    return np.where(te.recentVsProfile.to_numpy(float) >= 1.5, sur, 0.5 * med + 0.5 * glm)

def synth(seed, extra):
    return [(te, fit_pred(tr, te, extra)) for _, tr, te in lab.folds(seed)]

variants = {
    "ratio (baseline)": {},
    "+ sameHourVsProfile": {"add": ["sameHourVsProfile"]},
    "+ expectedVsProfile": {"add": ["expectedVsProfile"]},
    "scale-free: drop raw counts, + sameHourVsProfile": {"drop": ["recentVelocity", "priorVelocity", "sameHourMedian", "expectedDemand"], "add": ["sameHourVsProfile"]},
}
if __name__ == "__main__":
    out = {}
    for name, extra in variants.items():
        parts = [x for xs in Parallel(n_jobs=5)(delayed(synth)(s, extra) for s in "s1,s2,s3,s4,s5".split(",")) for x in xs]
        te = pd.concat([t for t, _ in parts]); p = np.concatenate([q for _, q in parts])
        rs = score(te, p)
        rd = dblab.acc(fit_pred(dblab.tr, dblab.te, extra))
        out[name] = {"synth": rs, "db": rd}
        print(f"{name:<50} practice {rs['acc']*100:.2f} (surge MAE {rs['surgeMae']:.2f})  your orders {rd*100:.2f}", flush=True)
    json.dump(out, open(res_path(f"feat.json"), "w"), default=float)
