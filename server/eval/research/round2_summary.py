"""Error breakdown, normal-level error and train-vs-test error for v5 and v6 rows (practice seeds) -> results/v6/round2_summary.json."""
import os, json, numpy as np, pandas as pd
from joblib import Parallel, delayed
import lab
from lab import V5, folds, phase

SEEDS = ["s1", "s2", "s3", "s4", "s5"]

class V6(V5):
    def predict(self, te):
        a, b = self.parts(te)
        w = np.where(te.recentVsProfile.to_numpy(float) >= 1.5, 1.0, 0.5)
        return w * a + (1 - w) * b

def one(cls, data, seed):
    lab.DATA = lab.Path(data); lab._cache.clear()
    out = []
    for _, tr, te in folds(seed, 14):
        m = cls().fit(tr)
        out.append((te, m.predict(te), np.abs(np.maximum(0, np.round(m.predict(tr))) - tr.label).mean(), len(tr)))
    return out

res = {}
for name, cls, data in [("v5", V5, "dv/A_legacy"), ("v6", V6, "dv/V6_p0_z35")]:
    parts = [p for ps in Parallel(n_jobs=5)(delayed(one)(cls, data, s) for s in SEEDS) for p in ps]
    te = pd.concat([p[0] for p in parts]); pred = np.concatenate([p[1] for p in parts])
    y = te.label.to_numpy(float)
    te = te.assign(model=np.abs(np.maximum(0, np.round(pred)) - y), causal=np.abs(np.round(te.causalRate) - y))
    te = te.sort_values(["seed", "origin", "area", "category", "t"])
    prev_fest = te.groupby(["seed", "origin", "area", "category"]).festM.shift(1).fillna(1)
    ph = phase(te)
    ph = np.where((te.festM == 1) & (prev_fest > 1), "festival", ph)
    ph = np.where((te.festM == 1) & (te.festivalMultiplier > 1), "hour before festival", ph)
    te["phase"] = ph
    tot = te.label.sum()
    g = te.groupby("phase").agg(n=("label", "size"), model=("model", "sum"), causal=("causal", "sum"))
    true = te.normal * np.where(te.category == "beverages", 1.075, 1.0)
    lr = np.log(te.profileDemand / te.festivalMultiplier / true)
    big = te.scale >= 4
    res[name] = {
        "acc": 1 - te.model.sum() / tot, "causalAcc": 1 - te.causal.sum() / tot,
        "phases": {k: {"n": int(r.n), "mae": r.model / r.n, "causalMae": r.causal / r.n, "gapPts": (r.model - r.causal) / tot * 100} for k, r in g.iterrows()},
        "profile": {"bias": float(np.exp(lr.mean()) - 1), "sd": float(lr.std()), "sdBigStores": float(lr[big].std()), "sdWeekend": float(lr[te.isWeekend == 1].std()), "sdWeekday": float(lr[te.isWeekend == 0].std())},
        "trainMae": float(np.average([p[2] for p in parts], weights=[p[3] for p in parts])), "testMae": float(te.model.mean()),
    }
    print(name, f"acc {res[name]['acc']*100:.2f} causal {res[name]['causalAcc']*100:.2f} train {res[name]['trainMae']:.3f} test {res[name]['testMae']:.3f}", {k: round(v["gapPts"], 2) for k, v in res[name]["phases"].items()}, {k: round(v, 3) for k, v in res[name]["profile"].items()})
json.dump(res, open("results/v6/round2_summary.json", "w"), indent=1, default=float)
