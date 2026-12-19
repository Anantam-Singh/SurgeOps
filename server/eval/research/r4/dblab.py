"""Lab on your orders (snapshot hold-out rows): replicate JS, then look at where the plain normal level misses."""
import sys, os, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from ratio import base
from sklearn.ensemble import HistGradientBoostingRegressor
d = pd.read_csv(os.path.join(RESEARCH, "dv", "DB", "db.csv"))
tr, te = d[d.split == "train"], d[d.split == "test"]
y = te.label.to_numpy(float)
acc = lambda p: 1 - np.abs(np.maximum(0, np.round(p)) - y).sum() / y.sum()
def fit_parts(tr, te, ratio=True, abs_kw={}, poi_kw={}, feats=lab.F14):
    sw = lab.recency(tr); X = tr[feats].to_numpy(float); b = base(tr) if ratio else np.ones(len(tr)); yy = tr.label.to_numpy(float)
    h = HistGradientBoostingRegressor(**{**lab.ABS, **abs_kw}).fit(X, yy / b, sample_weight=sw * b)
    p = HistGradientBoostingRegressor(**{**lab.POI, **poi_kw}).fit(X, yy / b, sample_weight=sw * b)
    g = lab.PoissonRegressor(alpha=1e-4, max_iter=1000).fit(lab.glm_design(tr), yy, sample_weight=sw)
    Xt = te[feats].to_numpy(float); bt = base(te) if ratio else np.ones(len(te))
    return np.maximum(0, h.predict(Xt) * bt), np.maximum(0, p.predict(Xt) * bt), np.maximum(0, g.predict(lab.glm_design(te)))
def blend(med, sur, glm, te, w=0.5, sw=1.5, wp=0.0):
    s = te.recentVsProfile.to_numpy(float) >= sw
    return np.where(s, sur, w * med + (1 - w - wp) * glm + wp * te.profileDemand.to_numpy(float))
if __name__ == "__main__":
    for ratio in (False, True):
        med, sur, glm = fit_parts(tr, te, ratio)
        print(f"ratio={ratio}: 50/50 {acc(blend(med, sur, glm, te))*100:.2f}  gbm only {acc(blend(med,sur,glm,te,1))*100:.2f}  glm only {acc(blend(med,sur,glm,te,0))*100:.2f}  profile calm {acc(blend(med,sur,glm,te,0,wp=1))*100:.2f}")
    print("profile alone", round(acc(te.profileDemand)*100, 2), " last hour", round(acc(te.recentVelocity)*100, 2), " same hour median", round(acc(te.sameHourMedian)*100, 2), " expectedDemand", round(acc(te.expectedDemand)*100,2))
    t = te.assign(prof_err=np.log((te.label + 0.5) / (te.profileDemand + 0.5)), h=te.hourOfDay)
    print(t.groupby("areaName").agg(n=("label", "size"), y=("label", "mean"), prof=("profileDemand", "mean"), logerr=("prof_err", "mean")).round(3).to_string())
    print(t.groupby("h").agg(y=("label", "mean"), prof=("profileDemand", "mean"), logerr=("prof_err", "mean")).round(2).T.to_string())
    print(t.groupby("category").agg(y=("label", "mean"), prof=("profileDemand", "mean"), logerr=("prof_err", "mean")).round(3).to_string())
