import numpy as np, pandas as pd, sys, json
from lab import V5, run, score, fmt, F14

def oracle_profile(d):
    d = d.copy()
    d["profileDemand"] = d.normal * d.festM
    d["recentVsProfile"] = (d.recentVelocity + 1) / (d.normalPrev + 1)
    d["priorVsProfile"] = (d.priorVelocity + 1) / (d.normalPrev2 + 1)
    return d

def fest_fix(d):
    d = d.copy()
    f = d.festivalMultiplier.to_numpy(float)
    d["profileDemand"] = d.profileDemand / f * d.festM
    d["expectedDemand"] = d.expectedDemand / f * d.festM
    d["festivalMultiplier"] = d.festM
    return d

class Wrap(V5):
    def __init__(self, tf=None, feats=None):
        self.tf = tf
        if feats: self.feats = feats
    def fit(self, tr): return super().fit(self.tf(tr) if self.tf else tr)
    def predict(self, te): return super().predict(self.tf(te) if self.tf else te)

C = {
  "v5": lambda: Wrap(),
  "oracle profile (upper bound)": lambda: Wrap(oracle_profile),
  "festival boundary fixed": lambda: Wrap(fest_fix),
  "+ runLen": lambda: Wrap(None, F14 + ["runLen"]),
  "+ runLen, ratio3": lambda: Wrap(None, F14 + ["runLen", "ratio3"]),
  "+ maxRatio3": lambda: Wrap(None, F14 + ["maxRatio3"]),
  "+ todayRatio": lambda: Wrap(None, F14 + ["todayRatio"]),
  "+ lag1share": lambda: Wrap(None, F14 + ["lag1share"]),
}
seeds = sys.argv[1].split(","); lb = int(sys.argv[2])
out = {}
for k, f in C.items():
    te, p = run(f, seeds, lb)
    out[k] = score(te, p)
    print(f"{k:<32} {fmt(out[k])}", flush=True)
json.dump(out, open(f"results/upper_{sys.argv[3]}.json", "w"), indent=1, default=float)
