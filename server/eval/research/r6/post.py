"""Round 6: ideas applied after the models, scored from the cached parts (r6/cache.py).
Every choice that depends on data is made on the fold's own held-out validation hours, as v9 does."""
import os, sys, pickle, json
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
RESEARCH = os.path.dirname(HERE)
GRID = [(a / 10, c / 10) for a in range(11) for c in range(11 - a)]   # (median booster, normal level); GLM gets the rest

def load(name):
    return pickle.load(open(os.path.join(RESEARCH, "dv", "r6", f"{name}.pkl"), "rb"))

def calm(P, a, c):
    return a * P["med"] + (1 - a - c) * P["glm"] + c * P["prof"]

def to_int(x, theta=0.5):
    return np.maximum(0, np.floor(np.asarray(x, float) + theta))

def err(pred, y, theta=0.5):
    return np.abs(to_int(pred, theta) - y).sum()

def choose(P, mask, thetas=(0.5,), grid=GRID):
    """(a, c, theta) with the smallest validation error on the rows in mask; strict improvement, v9's order."""
    y = P["label"][mask]; best, pick = None, (0.5, 0.0, 0.5)
    for th in thetas:
        for a, c in grid:
            e = err(calm(P, a, c)[mask], y, th)
            if best is None or e < best - 1e-9: best, pick = e, (a, c, th)
    return pick

def v9(F, val="val48"):
    V, T = F[val], F["test"]
    a, c, _ = choose(V, ~V["s"])
    return np.where(T["s"], T["sur"], calm(T, a, c)), 0.5

THETAS = (0.3, 0.35, 0.4, 0.45, 0.5)

def theta_fixed(F, th_calm=0.5, th_surge=0.5):
    """v9 with the rounding point moved: forecast = floor(x + theta) instead of round(x)."""
    V, T = F["val48"], F["test"]
    a, c, _ = choose(V, ~V["s"])
    return np.where(T["s"], T["sur"], calm(T, a, c)), np.where(T["s"], th_surge, th_calm)

def theta_chosen(F, thetas=THETAS, surge=True):
    """Rounding point chosen on validation hours with the calm blend (and separately for surge hours)."""
    V, T = F["val48"], F["test"]
    a, c, th = choose(V, ~V["s"], thetas)
    ts = 0.5
    if surge and V["s"].sum() >= 10:
        ys = V["label"][V["s"]]; ts = min(thetas[::-1], key=lambda t: err(V["sur"][V["s"]], ys, t))
    return np.where(T["s"], T["sur"], calm(T, a, c)), np.where(T["s"], ts, th)

def gated(F, q=0.5, min_rows=60):
    """Separate calm blends for small and large normal levels (split at the validation median)."""
    V, T = F["val48"], F["test"]
    cut = np.quantile(V["prof"][~V["s"]], q)
    out = np.where(T["s"], T["sur"], 0.0)
    a0, c0, _ = choose(V, ~V["s"])
    for vm, tm in ((V["prof"] < cut, T["prof"] < cut), (V["prof"] >= cut, T["prof"] >= cut)):
        m = ~V["s"] & vm
        a, c, _ = choose(V, m) if m.sum() >= min_rows else (a0, c0, 0.5)
        out = np.where(~T["s"] & tm, calm(T, a, c), out)
    return out, 0.5

def surge_mix(F, val="val48", ws=tuple(np.round(np.arange(0, 1.01, 0.1), 1))):
    """Surge hours: w x surge booster + (1 - w) x the calm blend, w chosen on validation surge hours."""
    V48, V, T = F["val48"], F[val], F["test"]
    a, c, _ = choose(V48, ~V48["s"])
    ys, vs = V["label"][V["s"]], V["s"]
    w = 1.0
    if vs.sum() >= 10:
        best = None
        for x in ws[::-1]:   # ties keep the larger surge weight (v9: 1)
            e = err(x * V["sur"][vs] + (1 - x) * calm(V, a, c)[vs], ys)
            if best is None or e < best - 1e-9: best, w = e, x
    return np.where(T["s"], w * T["sur"] + (1 - w) * calm(T, a, c), calm(T, a, c)), 0.5

def surge_fixed(F, w=1.0, switch=1.5):
    """Fixed surge weight and switch level (calm blend chosen on validation hours below the switch)."""
    V, T = F["val48"], F["test"]
    vs, ts = V["recentVsProfile"] >= switch, T["recentVsProfile"] >= switch
    a, c, _ = choose(V, ~vs)
    return np.where(ts, w * T["sur"] + (1 - w) * calm(T, a, c), calm(T, a, c)), 0.5

def acc(folds, method, **kw):
    """Pooled accuracy over folds; method(F, **kw) -> (forecast, theta or per-row thetas)."""
    num = den = 0.0
    for F in folds:
        p, th = method(F, **kw)
        y = F["test"]["label"]
        num += np.abs(to_int(p, th) - y).sum(); den += y.sum()
    return 1 - num / den

if __name__ == "__main__":
    for name in sys.argv[1:]:
        folds = load(name)
        rows = {"v9": acc(folds, v9)}
        for t in THETAS[:-1]:
            rows[f"round at {t} (calm)"] = acc(folds, theta_fixed, th_calm=t)
            rows[f"round at {t} (surge)"] = acc(folds, theta_fixed, th_surge=t)
            rows[f"round at {t} (all)"] = acc(folds, theta_fixed, th_calm=t, th_surge=t)
        rows["rounding chosen on 48 h"] = acc(folds, theta_chosen)
        rows["rounding chosen on 48 h, calm only"] = acc(folds, theta_chosen, surge=False)
        rows["two blends by store size"] = acc(folds, gated)
        rows["surge weight chosen on 48 h"] = acc(folds, surge_mix)
        rows["surge weight chosen on 96 h"] = acc(folds, surge_mix, val="val96")
        for w in (0.9, 0.8, 0.7): rows[f"surge weight {w}"] = acc(folds, surge_fixed, w=w)
        for k in (1.3, 1.4, 1.7, 2.0): rows[f"surge switch at {k}"] = acc(folds, surge_fixed, switch=k)
        for k, v in rows.items(): print(f"{name:<13} {k:<38} {v*100:.2f}  ({(v - rows['v9'])*100:+.2f})")
        os.makedirs(os.path.join(RESEARCH, "results", "v10"), exist_ok=True)
        json.dump(rows, open(os.path.join(RESEARCH, "results", "v10", f"post_{name}.json"), "w"), indent=1)
