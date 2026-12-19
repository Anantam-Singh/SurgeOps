"""Round 6: what the your-orders check is made of. Writes results/v10/db_anatomy.json."""
import os, sys, io, json, pickle, contextlib
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); RESEARCH = os.path.dirname(HERE)
sys.path.insert(0, HERE)
with contextlib.redirect_stdout(io.StringIO()): import demo_oracle as D
from post import load, choose, calm, to_int
GEN_NOW = 1796852712850
H = 3600_000
d = pd.read_csv(os.path.join(RESEARCH, "dv", "DB", "db.csv")); te = d[d.split == "test"].copy()
F = load("DB")[0]; T = F["test"]; a, c, _ = choose(F["val48"], ~F["val48"]["s"])
te["v9"] = to_int(np.where(T["s"], T["sur"], calm(T, a, c))); te["ae"] = (te.v9 - te.label).abs()
demo = te.areaName.isin(list(D.STORES))
last = {}
for o in D.snap["orders"]: last[o["areaId"]] = max(last.get(o["areaId"], 0), pd.Timestamp(o["placedAt"]).value // 10**6)
after = np.array([t - H >= last.get(ar, 0) for ar, t in zip(te.area, te.t)])
acc = lambda m: float(1 - te.ae[m].sum() / te.label[m].sum())
out = {
    "allRows": {"n": int(len(te)), "acc": acc(np.ones(len(te), bool))},
    "oldStores": {"n": int((~demo).sum()), "stores": int(te.areaName[~demo].nunique()), "unitsShare": float(te.label[~demo].sum() / te.label.sum()),
                  "errorShare": float(te.ae[~demo].sum() / te.ae.sum()), "acc": acc(~demo)},
    "afterLastOrder": {"n": int(after.sum()), "error": float(te.ae[after].sum())},
    "demoStores": {"n": int(demo.sum()), "acc": acc(demo), "accBeforeLastOrder": acc(demo & ~after)},
    "offsetMinutes": round(((te.t.iloc[0] - GEN_NOW) % H) / 60000, 1),
}
# The demo generator's own settings as a forecast: on the model's hours (as checked) and on its own hours.
o = pd.read_csv(os.path.join(RESEARCH, "dv", "r6", "demo_oracle.csv")); y = o.label
out["demoStores"]["oracleOnModelHours"] = float(1 - (o.oracle - y).abs().sum() / y.sum())
out["demoStores"]["v9OnModelHours"] = float(1 - (o.v9 - y).abs().sum() / y.sum())
al = pd.read_csv(os.path.join(RESEARCH, "dv", "DB_aligned", "db.csv")); ta = al[al.split == "test"]
accA = lambda p: float(1 - np.abs(np.floor(np.asarray(p, float) + .5) - ta.label).sum() / ta.label.sum())
FA = load("DB_aligned")[0]; TA = FA["test"]; aa, ca, _ = choose(FA["val48"], ~FA["val48"]["s"])
out["aligned"] = {"n": int(len(ta)), "oracle": accA(ta.oracle), "normalLevel": accA(ta.profileDemand), "sameHourMedian": accA(ta.sameHourMedian),
                  "lastHour": accA(ta.recentVelocity), "v9Lab": accA(np.where(TA["s"], TA["sur"], calm(TA, aa, ca)))}
json.dump(out, open(os.path.join(RESEARCH, "results", "v10", "db_anatomy.json"), "w"), indent=1)
print(json.dumps(out, indent=1))
