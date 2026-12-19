"""Round 4 summary: v7 vs v8 error by kind of hour, against the causal oracle and the hazard-aware ceiling."""
import os, sys, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from ratio import mk
from scipy.stats import poisson
seeds = "s1,s2,s3,s4,s5".split(",")

def ceiling_forecast(te):
    """Knows the normal rate, festival and a running event's size, but not whether it ends this hour."""
    c_now = te.causalRate.to_numpy(float)
    same = te.evSame.to_numpy(int) == 1
    c0 = c_now / np.where(same, te.evNow.to_numpy(float), 1.0)
    in_prev = te.evPrev.to_numpy(float) > 1
    q = (same & in_prev).sum() / in_prev.sum()
    fc = np.round(c_now)
    for i in np.flatnonzero(in_prev):
        a, b = c0[i], c0[i] * te.evPrev.to_numpy(float)[i]
        ks = np.arange(0, int(b * 3 + 30))
        fc[i] = ks[np.searchsorted((1 - q) * poisson.cdf(ks, a) + q * poisson.cdf(ks, b), 0.5)]
    return fc, q

out = {}
for name, M in (("v7", V7), ("v8", mk())):
    te, p = run(M, seeds)
    out[name] = {"overall": score(te, p), "pred": np.maximum(0, np.round(p))}
y = te.label.to_numpy(float); tot = y.sum(); ph = phase(te)
ceil, q = ceiling_forecast(te)
causal = np.round(te.causalRate.to_numpy(float))
res = {"q": q, "phases": {}, "overall": {k: v["overall"] for k, v in out.items()},
       "causalAcc": 1 - np.abs(causal - y).sum() / tot, "ceilingAcc": 1 - np.abs(ceil - y).sum() / tot}
for k in ["normal", "festival", "event onset (1st hour)", "event continuing", "event just ended"]:
    m = ph == k
    row = {"n": int(m.sum()), "share": float(m.mean())}
    for name, f in (("v7", out["v7"]["pred"]), ("v8", out["v8"]["pred"]), ("causal", causal), ("ceiling", ceil)):
        row[f"{name}Mae"] = float(np.abs(f - y)[m].mean()); row[f"{name}Bias"] = float((f - y)[m].mean())
        row[f"{name}LostPts"] = float((np.abs(f - y)[m].sum() - np.abs(ceil - y)[m].sum()) / tot * 100)
    res["phases"][k] = row
    print(f"{k:<24} n {row['n']:>5}  MAE v7 {row['v7Mae']:.2f}  v8 {row['v8Mae']:.2f}  ceiling {row['ceilingMae']:.2f}  causal {row['causalMae']:.2f}  | pts lost vs ceiling v7 {row['v7LostPts']:+.2f} v8 {row['v8LostPts']:+.2f}")
print(f"acc v7 {res['overall']['v7']['acc']*100:.2f}  v8 {res['overall']['v8']['acc']*100:.2f}  ceiling {res['ceilingAcc']*100:.2f}  causal oracle {res['causalAcc']*100:.2f}  (q={q:.3f})")
json.dump(res, open(res_path("round4_summary.json"), "w"), default=float)
