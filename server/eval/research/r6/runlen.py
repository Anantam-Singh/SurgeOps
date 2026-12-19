"""Round 6: does knowing how many hours a surge has already run help v9's boosters (which now learn multiples of
normal)? Round 2 found it flat on v6 (D24). v9 twin: calm blend chosen on the last 48 h, surge booster on surge hours."""
import os, sys, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "..", "r4"), os.path.join(HERE, "..", "r5")]
from common4 import *
from ratio import base
from sklearn.ensemble import HistGradientBoostingRegressor
from joblib import Parallel, delayed
from stack import GRID

def add_runlen(d):
    """Hours in a row, up to the last one, at 1.5x normal or more (computed from the rows, for data without the column)."""
    d = d.sort_values(["area", "category", "t"]).copy()
    run = np.zeros(len(d)); prev_key = None; prev_t = None; r = 0
    for i, (a, c, t, x) in enumerate(zip(d.area, d.category, d.t, d.recentVsProfile)):
        if (a, c) != prev_key or t - prev_t != 3600_000: r = 0
        r = r + 1 if x >= 1.5 else 0
        run[i] = r; prev_key, prev_t = (a, c), t
    d["runLen"] = run
    # 3 hours ago vs normal = the last-hour ratio of the row two hours earlier (same series, consecutive hours)
    key = dict(zip(zip(d.area, d.category, d.t), d.recentVsProfile))
    d["ratio3"] = [key.get((a, c, t - 2 * 3600_000), pv) for a, c, t, pv in zip(d.area, d.category, d.t, d.priorVsProfile)]
    return d

def parts(tr, te, feats):
    sw = lab.recency(tr); b = base(tr); y = tr.label.to_numpy(float)
    X, Xt, bt = tr[feats].to_numpy(float), te[feats].to_numpy(float), base(te)
    h = HistGradientBoostingRegressor(**lab.ABS).fit(X, y / b, sample_weight=sw * b)
    p = HistGradientBoostingRegressor(**lab.POI).fit(X, y / b, sample_weight=sw * b)
    g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), y, sample_weight=sw)
    return (np.maximum(0, h.predict(Xt) * bt), np.maximum(0, p.predict(Xt) * bt), np.maximum(0, g.predict(lab.glm_design(te))),
            te.profileDemand.to_numpy(float), te.recentVsProfile.to_numpy(float) >= 1.5)

def fit_pred(tr, te, feats):
    cut = tr.t.max() - 48 * 3600_000
    med, sur, glm, prof, s = parts(tr[tr.t <= cut], tr[tr.t > cut], feats)
    y = tr[tr.t > cut].label.to_numpy(float)[~s]; best, (a, c) = None, (0.5, 0.0)
    for aa, cc in GRID:
        e = np.abs(np.round(aa * med[~s] + (1 - aa - cc) * glm[~s] + cc * prof[~s]) - y).sum()
        if best is None or e < best - 1e-9: best, (a, c) = e, (aa, cc)
    med, sur, glm, prof, s = parts(tr, te, feats)
    return np.where(s, sur, a * med + (1 - a - c) * glm + c * prof)

VARIANTS = {"v9": lab.F14, "+ run length": lab.F14 + ["runLen"], "+ 3 h ago vs normal": lab.F14 + ["ratio3"],
            "+ run length, 3 h ago vs normal": lab.F14 + ["runLen", "ratio3"]}

def synth(seed, feats):
    return [(te, fit_pred(tr, te, feats)) for _, tr, te in lab.folds(seed)]

if __name__ == "__main__":
    data = os.path.basename(os.environ["LAB_DATA"].rstrip("/"))
    out = {}
    tag = os.environ.get("DB_TAG", "")
    db = add_runlen(pd.read_csv(os.path.join(RESEARCH, "dv", "DB" + (f"_{tag}" if tag else ""), "db.csv")))
    dba = add_runlen(pd.read_csv(os.path.join(RESEARCH, "dv", f"DBal_{tag}" if tag else "DB_aligned", "db.csv")))
    only = sys.argv[1].split("|") if len(sys.argv) > 1 else list(VARIANTS)
    for name in only:
        feats = VARIANTS[name]
        res = [x for xs in Parallel(n_jobs=5)(delayed(synth)(s, feats) for s in "s1,s2,s3,s4,s5".split(",")) for x in xs]
        te = pd.concat([r[0] for r in res]); p = np.concatenate([r[1] for r in res]); rs = score(te, p)
        o = {"synth": rs}
        if True:
            for k, d in (("db", db), ("dbAligned", dba)):
                tr_, te_ = d[d.split == "train"], d[d.split == "test"]; y = te_.label.to_numpy(float)
                o[k] = 1 - np.abs(np.maximum(0, np.round(fit_pred(tr_, te_, feats))) - y).sum() / y.sum()
        out[name] = o
        print(f"{data} | {name:<34} practice {rs['acc']*100:.2f} (surge MAE {rs['surgeMae']:.2f})"
              + f"  your orders {o['db']*100:.2f}  aligned {o['dbAligned']*100:.2f}", flush=True)
    os.makedirs(os.path.join(RESEARCH, "results", "v10"), exist_ok=True)
    path = os.path.join(RESEARCH, "results", "v10", f"runlen_{data}.json")
    old = json.load(open(path)) if os.path.exists(path) else {}
    json.dump({**old, **out}, open(path, "w"), default=float, indent=1)
