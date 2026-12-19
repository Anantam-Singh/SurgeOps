"""Round 6: where v9 still loses to the fair ceiling (knows the normal level, festivals and a surge's size once
it is running, but not the hour it ends), by kind of hour, on the practice worlds (cached parts)."""
import os, sys, json
import numpy as np
from scipy.stats import poisson
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from post import load, v9, to_int, RESEARCH

def phase(T):
    out = np.full(len(T["label"]), "normal", dtype=object)
    out[T["festM"] > 1] = "festival"
    out[(T["evNow"] == 1) & (T["evPrev"] > 1)] = "surge just ended"
    out[(T["evNow"] > 1) & (T["evSame"] == 0)] = "surge onset (1st hour)"
    out[T["evSame"] == 1] = "surge continuing"
    return out

def mix_median(lam0, lam1, q):
    out = np.empty(len(lam0))
    for i, (a, b) in enumerate(zip(lam0, lam1)):
        ks = np.arange(0, int(b * 3 + 30))
        out[i] = ks[np.searchsorted((1 - q) * poisson.cdf(ks, a) + q * poisson.cdf(ks, b), 0.5)]
    return out

if __name__ == "__main__":
    name = sys.argv[1] if len(sys.argv) > 1 else "Wsame_robust"
    folds = load(name)
    T = {k: np.concatenate([F["test"][k] for F in folds]) for k in folds[0]["test"]}
    pred = to_int(np.concatenate([v9(F)[0] for F in folds]))
    y = T["label"]; c_now = T["causalRate"]; same = T["evSame"] == 1
    c0 = c_now / np.where(same, T["evNow"], 1.0); in_prev = T["evPrev"] > 1
    q = (same & in_prev).sum() / in_prev.sum()
    ceil = np.round(c_now); ceil[in_prev] = mix_median(c0[in_prev], c0[in_prev] * T["evPrev"][in_prev], q)
    ph = phase(T); tot = y.sum(); res = {}
    print(f"{name}: v9 {100 - np.abs(pred - y).sum() / tot * 100:.2f}  fair ceiling {100 - np.abs(ceil - y).sum() / tot * 100:.2f}")
    for k in ["normal", "surge onset (1st hour)", "surge continuing", "surge just ended", "festival"]:
        m = ph == k
        gap = (np.abs(pred - y)[m].sum() - np.abs(ceil - y)[m].sum()) / tot * 100
        res[k] = {"n": int(m.sum()), "mae": float(np.abs(pred - y)[m].mean()), "ceilMae": float(np.abs(ceil - y)[m].mean()),
                  "bias": float((pred - y)[m].mean()), "gapPts": float(gap)}
        print(f"  {k:<24} n {m.sum():>5}  v9 MAE {res[k]['mae']:.2f}  ceiling {res[k]['ceilMae']:.2f}  bias {res[k]['bias']:+.2f}  gap {gap:+.2f} pts")
    # Normal hours by store size: is the remaining calm-hour gap in small or big series?
    m = ph == "normal"
    for lo, hi in ((0, 2), (2, 5), (5, 10), (10, 20), (20, 1e9)):
        mm = m & (T["profileDemand"] >= lo) & (T["profileDemand"] < hi)
        print(f"    normal, normal level {lo}-{hi}: n {mm.sum():>5}  gap {(np.abs(pred - y)[mm].sum() - np.abs(ceil - y)[mm].sum()) / tot * 100:+.2f} pts  bias {(pred - y)[mm].mean():+.2f}  ceiling bias {(ceil - y)[mm].mean():+.2f}")
    os.makedirs(os.path.join(RESEARCH, "results", "v10"), exist_ok=True)
    json.dump({"q": q, "phases": res}, open(os.path.join(RESEARCH, "results", "v10", f"gap_{name}.json"), "w"), indent=1)
