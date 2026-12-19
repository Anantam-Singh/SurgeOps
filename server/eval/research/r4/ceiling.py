"""A truly causal ceiling: like the causal oracle, but it doesn't know whether a running surge ends this hour."""
import os, sys, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from scipy.stats import poisson
te = pd.concat([lab.load(s)[lambda d: d.split == "test"] for s in "s1,s2,s3,s4,s5".split(",")])
y = te.label.to_numpy(float)
c_now = te.causalRate.to_numpy(float)
ev_same = te.evSame.to_numpy(int) == 1
mult_now = np.where(ev_same, te.evNow.to_numpy(float), 1.0)
c0 = c_now / mult_now                       # causal rate without the event
in_prev = te.evPrev.to_numpy(float) > 1
q = (ev_same & in_prev).sum() / in_prev.sum()
def mix_median(lam0, lam1, q):
    out = np.empty(len(lam0))
    for i, (a, b) in enumerate(zip(lam0, lam1)):
        ks = np.arange(0, int(b * 3 + 30))
        cdf = (1 - q) * poisson.cdf(ks, a) + q * poisson.cdf(ks, b)
        out[i] = ks[np.searchsorted(cdf, 0.5)]
    return out
fc = np.round(c_now)
fc[in_prev] = mix_median(c0[in_prev], c0[in_prev] * te.evPrev.to_numpy(float)[in_prev], q)
acc = lambda f: 1 - np.abs(f - y).sum() / y.sum()
print(f"q={q:.3f}  causal oracle {acc(np.round(c_now))*100:.2f}  hazard-aware ceiling {acc(fc)*100:.2f}")
ph = phase(te)
for k in ["event continuing", "event just ended", "normal", "festival", "event onset (1st hour)"]:
    m = ph == k
    print(f"  {k:<24} causal MAE {np.abs(np.round(c_now)-y)[m].mean():.2f}  ceiling MAE {np.abs(fc-y)[m].mean():.2f}")
json.dump({"q": q, "causal": acc(np.round(c_now)), "ceiling": acc(fc)}, open(res_path(f"ceiling.json"), "w"))
