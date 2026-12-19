import numpy as np, pandas as pd, sys
from lab import V5, run, score, fmt, phase
seeds = sys.argv[1].split(",")
lookback = int(sys.argv[2]) if len(sys.argv) > 2 else 14
te, pred = run(V5, seeds, lookback)
y = te.label.to_numpy(float)
te = te.assign(v5=np.abs(np.maximum(0, np.round(pred)) - y), causal=np.abs(np.round(te.causalRate) - y), oracle=np.abs(te.oracle - y))
te = te.sort_values(["seed", "origin", "area", "category", "t"])
prev_fest = te.groupby(["seed", "origin", "area", "category"]).festM.shift(1).fillna(1)
ph = phase(te)
ph = np.where((te.festM == 1) & (prev_fest > 1), "festival just ended", ph)
ph = np.where((te.festM == 1) & (te.festivalMultiplier > 1), "hour before festival (flagged)", ph)
te["phase"] = ph
print(fmt(score(te, pred)))
tot = y.sum()
g = te.groupby("phase").agg(n=("label", "size"), units=("label", "sum"), v5=("v5", "sum"), causal=("causal", "sum"), oracle=("oracle", "sum"))
g["share_rows"] = g.n / g.n.sum() * 100
g["v5_mae"] = g.v5 / g.n; g["causal_mae"] = g.causal / g.n; g["oracle_mae"] = g.oracle / g.n
g["gap_pts"] = (g.v5 - g.causal) / tot * 100   # accuracy points lost vs causal oracle
g["gap_share"] = (g.v5 - g.causal) / (g.v5 - g.causal).sum() * 100
print(g[["n", "share_rows", "v5_mae", "causal_mae", "oracle_mae", "gap_pts", "gap_share"]].round(2).sort_values("gap_pts", ascending=False).to_string())
print(f"total: v5 acc {100 - te.v5.sum()/tot*100:.2f}  causal {100 - te.causal.sum()/tot*100:.2f}  oracle {100 - te.oracle.sum()/tot*100:.2f}")
# by store scale on normal hours
n = te[te.phase == "normal"]
print(n.groupby("scale").agg(n=("label", "size"), v5=("v5", "mean"), causal=("causal", "mean"), oracle=("oracle", "mean")).round(3).to_string())
