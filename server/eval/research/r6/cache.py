"""Round 6: cache v9's parts (median booster, surge booster, GLM, normal level) on each fold's held-out
validation hours and test hours, so ideas applied after the models (rounding, blends, surge handling)
can be scored without refitting. Writes dv/r6/<data>.pkl (dv/ stays out of git)."""
import os, sys, pickle
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "..", "r4"), os.path.join(HERE, "..", "r5")]
from common4 import *
import stack
# Extra booster inputs beyond v9's 14 (v10: FEATS_EXTRA=thirdHourVsProfile); the GLM keeps its design.
EXTRA = [f for f in os.environ.get("FEATS_EXTRA", "").split(",") if f]

def parts(tr, te):
    if not EXTRA: return stack.parts(tr, te)
    from ratio import base
    from sklearn.ensemble import HistGradientBoostingRegressor
    feats = lab.F14 + EXTRA
    sw = lab.recency(tr); b = base(tr); y = tr.label.to_numpy(float)
    X, Xt, bt = tr[feats].to_numpy(float), te[feats].to_numpy(float), base(te)
    h = HistGradientBoostingRegressor(**lab.ABS).fit(X, y / b, sample_weight=sw * b)
    p = HistGradientBoostingRegressor(**lab.POI).fit(X, y / b, sample_weight=sw * b)
    g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), y, sample_weight=sw)
    return (np.maximum(0, h.predict(Xt) * bt), np.maximum(0, p.predict(Xt) * bt), np.maximum(0, g.predict(lab.glm_design(te))),
            te.profileDemand.to_numpy(float), te.recentVsProfile.to_numpy(float) >= 1.5)
from joblib import Parallel, delayed

PARTS = ["med", "sur", "glm", "prof", "s"]
KEEP = ["label", "t", "area", "category", "recentVsProfile", "priorVsProfile", "profileDemand", "recentVelocity", "priorVelocity",
        "sameHourMedian", "hourOfDay", "isWeekend", "categoryIndex", "festivalMultiplier"]
TRUTH = ["evNow", "evPrev", "evSame", "festM", "causalRate", "oracle"]
VAL_HOURS = tuple(int(h) for h in os.environ.get("VAL_HOURS", "48,96").split(","))

def pack(fit, val):
    return {**dict(zip(PARTS, parts(fit, val))), **{c: val[c].to_numpy() for c in KEEP + [c for c in TRUTH if c in val]}}

def fold(tr, te):
    out = {"test": pack(tr, te)}
    for h in VAL_HOURS:
        cut = tr.t.max() - h * 3600_000
        out[f"val{h}"] = pack(tr[tr.t <= cut], tr[tr.t > cut])
    return out

def seed_folds(seed):
    return [fold(tr, te) for _, tr, te in lab.folds(seed)]

if __name__ == "__main__":
    os.makedirs(os.path.join(RESEARCH, "dv", "r6"), exist_ok=True)
    name = sys.argv[1]   # Wsame_robust | Wvar_robust | DB
    if name.startswith("DB"):
        d = pd.read_csv(os.path.join(RESEARCH, "dv", name, "db.csv"))
        folds = [fold(d[d.split == "train"], d[d.split == "test"])]
    else:
        assert os.path.basename(os.environ["LAB_DATA"].rstrip("/")) == name, "set LAB_DATA=dv/<name> (workers read it)"
        folds = [f for fs in Parallel(n_jobs=5)(delayed(seed_folds)(s) for s in "s1,s2,s3,s4,s5".split(",")) for f in fs]
    pickle.dump(folds, open(os.path.join(RESEARCH, "dv", "r6", f"{name}.pkl"), "wb"))
    print(name, len(folds), "folds cached")
