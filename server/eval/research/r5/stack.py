"""Round 5: calm-hour blend weights (median booster / GLM / plain normal level) chosen on the last hours of the training window."""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "r4"))
from common4 import *
from ratio import base
from sklearn.ensemble import HistGradientBoostingRegressor
from joblib import Parallel, delayed
import dblab
OUT5 = os.path.join(RESEARCH, "results", "v9"); os.makedirs(OUT5, exist_ok=True)

def parts(tr, te):
    sw = lab.recency(tr); b = base(tr); y = tr.label.to_numpy(float)
    X = tr[lab.F14].to_numpy(float); Xt = te[lab.F14].to_numpy(float); bt = base(te)
    h = HistGradientBoostingRegressor(**lab.ABS).fit(X, y / b, sample_weight=sw * b)
    p = HistGradientBoostingRegressor(**lab.POI).fit(X, y / b, sample_weight=sw * b)
    g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), y, sample_weight=sw)
    return (np.maximum(0, h.predict(Xt) * bt), np.maximum(0, p.predict(Xt) * bt), np.maximum(0, g.predict(lab.glm_design(te))),
            te.profileDemand.to_numpy(float), te.recentVsProfile.to_numpy(float) >= 1.5)

GRID = [(a / 10, c / 10) for a in range(11) for c in range(11 - a)]   # (median booster, normal level); GLM gets the rest

def choose(tr, val_hours, allow_profile=True, step=None, tol=0.0):
    cut = tr.t.max() - val_hours * 3600_000
    fit, val = tr[tr.t <= cut], tr[tr.t > cut]
    med, sur, glm, prof, s = parts(fit, val)
    y = val.label.to_numpy(float)[~s]
    best, bw = None, (0.5, 0.0)
    for a, c in GRID:
        if not allow_profile and c > 0: continue
        e = np.abs(np.round(a * med[~s] + (1 - a - c) * glm[~s] + c * prof[~s]) - y).sum()
        if best is None or e < best - 1e-9: best, bw = e, (a, c)
    e0 = np.abs(np.round(0.5 * med[~s] + 0.5 * glm[~s]) - y).sum()
    return bw if best < (1 - tol) * e0 else (0.5, 0.0)

def fit_pred(tr, te, val_hours=48, allow_profile=True, fixed=None, tol=0.0):
    a, c = fixed if fixed else choose(tr, val_hours, allow_profile, tol=tol)
    med, sur, glm, prof, s = parts(tr, te)
    return np.where(s, sur, a * med + (1 - a - c) * glm + c * prof), (a, c)

def synth(seed, kw):
    return [(te, *fit_pred(tr, te, **kw)) for _, tr, te in lab.folds(seed)]

variants = {
    "v8 fixed 50/50": {"fixed": (0.5, 0.0)},
    "chosen on last 48 h": {},
    "chosen on last 48 h, no normal level": {"allow_profile": False},
    "chosen on last 24 h": {"val_hours": 24},
    "chosen on last 72 h": {"val_hours": 72},
    "chosen on 48 h, only if 1% better": {"tol": 0.01},
    "chosen on 48 h, only if 2% better": {"tol": 0.02},
}
if __name__ == "__main__":
    data = os.path.basename(os.environ["LAB_DATA"])
    only = sys.argv[1].split("|") if len(sys.argv) > 1 else list(variants)
    path = os.path.join(OUT5, f"stack_{data}.json")
    out = json.load(open(path)) if os.path.exists(path) else {}
    for name in only:
        kw = variants[name]
        res = [x for xs in Parallel(n_jobs=5)(delayed(synth)(s, kw) for s in "s1,s2,s3,s4,s5".split(",")) for x in xs]
        te = pd.concat([r[0] for r in res]); p = np.concatenate([r[1] for r in res]); ws = [r[2] for r in res]
        rs = score(te, p)
        pd_, wd = fit_pred(dblab.tr, dblab.te, **kw); rd = dblab.acc(pd_)
        out[name] = {"synth": rs, "db": rd, "weightsSynth": ws, "weightsDb": wd}
        mean_w = np.mean(ws, 0)
        print(f"{name:<38} practice {rs['acc']*100:.2f} (avg weights booster {mean_w[0]:.2f}, normal {mean_w[1]:.2f})  your orders {rd*100:.2f} (weights {wd})", flush=True)
        json.dump(out, open(path, "w"), default=float)
