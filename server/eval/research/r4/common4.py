"""Round 4 lab helpers: v7 replica on dv/<variant> (production v7 rows + truth columns, from wvariants.sh)."""
import os, sys
RESEARCH = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # server/eval/research
sys.path.insert(0, RESEARCH)
os.environ.setdefault("LAB_DATA", os.path.join(RESEARCH, "dv", "Wsame_robust"))
OUT = os.path.join(RESEARCH, "results", "v8")
os.makedirs(OUT, exist_ok=True)
res_path = lambda name: os.path.join(OUT, name)
import numpy as np, pandas as pd
import lab
from lab import V5, run, score, fmt, phase

class V7(V5):
    """Production v7: abs booster 50/50 with Poisson GLM; surge booster carries the forecast when last hour >= 1.5x normal."""
    def predict(self, te):
        a, b = self.parts(te)
        w = np.where(te.recentVsProfile.to_numpy(float) >= self.switch, 1.0, self.w)
        return w * a + (1 - w) * b

def decompose(te, pred, label="model"):
    y = te.label.to_numpy(float)
    p = np.maximum(0, np.round(pred))
    te = te.assign(m=np.abs(p - y), causal=np.abs(np.round(te.causalRate) - y), oracle=np.abs(te.oracle - y), err=p - y, cerr=np.round(te.causalRate) - y)
    te["phase"] = phase(te)
    tot = y.sum()
    g = te.groupby("phase").agg(n=("label", "size"), m=("m", "sum"), causal=("causal", "sum"), bias=("err", "mean"), cbias=("cerr", "mean"))
    g["mae"] = g.m / g.n; g["causalMae"] = g.causal / g.n; g["gapPts"] = (g.m - g.causal) / tot * 100
    print(g[["n", "mae", "causalMae", "bias", "cbias", "gapPts"]].round(3).sort_values("gapPts", ascending=False).to_string())
    print(f"{label}: acc {100 - te.m.sum()/tot*100:.2f}  causal {100 - te.causal.sum()/tot*100:.2f}  oracle {100 - te.oracle.sum()/tot*100:.2f}")
    return g
