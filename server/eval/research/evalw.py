"""Score exported variants with the production v6 ensemble (surge booster carries surges)."""
import os, sys, json
name, seeds = sys.argv[1], sys.argv[2].split(",")
os.environ["LAB_DATA"] = f"dv/{name}"
import numpy as np, lab
from lab import V5, run, score, fmt
class V6(V5):
    def predict(self, te):
        a, b = self.parts(te)
        w = np.where(te.recentVsProfile.to_numpy(float) >= self.switch, 1.0, self.w)
        return w * a + (1 - w) * b
te, p = run(V6, seeds)
r = score(te, p)
wk = te.isWeekend == 1
yy = te.label.to_numpy(float); pp = np.maximum(0, np.round(p))
r["accWeekend"] = 1 - np.abs(pp - yy)[wk.to_numpy()].sum() / yy[wk.to_numpy()].sum()
r["accWeekday"] = 1 - np.abs(pp - yy)[~wk.to_numpy()].sum() / yy[~wk.to_numpy()].sum()
print(f"{name:<26} {fmt(r)} | wkend {r['accWeekend']*100:.2f} wkday {r['accWeekday']*100:.2f}", flush=True)
os.makedirs("results/v7", exist_ok=True)
json.dump(r, open(f"results/v7/{name}.json", "w"), default=float)
