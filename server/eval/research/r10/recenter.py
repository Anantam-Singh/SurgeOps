"""Round 10, step 3: correct the forecast by how far off it has been lately.

    python r10/recenter.py <r9 folder> <r10 folder> choose|confirm

factor = ((sold + k * usual) / (forecast + k * usual)) over the last days whose
sales are already known, per chain, category, shop, or shop and category.
"""
import sys

import numpy as np
import pandas as pd

from common import HISTORY, load, matrix, splits, teach, use

S = splits(load(sys.argv[1], sys.argv[2]), sys.argv[3]); names = list(dict.fromkeys(s[0] for s in S))
frames = []
for name, cn, u, t in S:
    f = pd.DataFrame({k: t[k] for k in ("net", "shop", "cat", "t", "ahead", "y")}); f["p"] = use(teach(cn, u, HISTORY).predict(matrix(t, HISTORY)), t); f["set"] = name; f["part"] = len(frames); frames.append(f)
f = pd.concat(frames, ignore_index=True); f["day"] = f.t.astype(int); base = np.abs(np.round(f.p) - f.y)
SCOPES = {"chain": [], "category": ["cat"], "shop": ["shop"], "shop and category": ["shop", "cat"]}
def corrected(scope, window, k):
    keys = ["part", "net", "ahead"] + SCOPES[scope]; g = f.groupby(keys + ["day"])[["y", "p"]].sum().reset_index(); out = []
    for _, h in g.groupby(keys):
        h = h.set_index("day").reindex(range(h.day.min(), h.day.max() + 1)); a = int(_[2])
        s = h[["y", "p"]].rolling(window, min_periods=1).sum().shift(a); usual = k * h.p.expanding().mean().shift(a)  # yesterday (or the day before) is the last known
        h["f"] = ((s.y + usual) / (s.p + usual)).fillna(1).clip(.6, 1.6); out.append(h.dropna(subset=keys).reset_index())
    m = f.merge(pd.concat(out)[keys + ["day", "f"]], on=keys + ["day"], how="left"); return f.p * m.f.fillna(1).to_numpy()
print(sys.argv[3], "- change in error\n" + " " * 40 + "".join(f"{n:>20}" for n in names))
print(f"{'too low or high now (forecast / sold)':<40}" + "".join(f"{f.p[f.set == n].sum() / f.y[f.set == n].sum():>20.3f}" for n in names))
tries = [] if sys.argv[3] == "confirm" else [("chain", 7, 7), ("chain", 14, 7), ("category", 7, 7), ("category", 14, 14), ("shop", 7, 7), ("shop", 14, 14), ("shop and category", 14, 14), ("shop and category", 28, 28), ("shop and category", 56, 14)]
for scope, w, k in tries:
    e = np.abs(np.round(corrected(scope, w, k)) - f.y); print(f"{scope + f', {w} days, damping {k}':<40}" + "".join(f"{e[f.set == n].sum() / base[f.set == n].sum() - 1:>20.2%}" for n in names), flush=True)

print("\nonly when it would have lowered the chain's error by a margin over its last 14 known days (at least 7)")
def gated(q, margin):
    d = pd.DataFrame({"part": f.part, "net": f.net, "ahead": f.ahead, "day": f.day, "a": base, "b": np.abs(np.round(q) - f.y)}); g = d.groupby(["part", "net", "ahead", "day"])[["a", "b"]].sum().reset_index(); out = []
    for key, h in g.groupby(["part", "net", "ahead"]):
        h = h.set_index("day").reindex(range(h.day.min(), h.day.max() + 1)); s = h[["a", "b"]].rolling(14, min_periods=7).sum().shift(int(key[2])); h["on"] = s.b < s.a * (1 - margin); out.append(h.dropna(subset=["part"]).reset_index())
    return f.merge(pd.concat(out)[["part", "net", "ahead", "day", "on"]], on=["part", "net", "ahead", "day"], how="left").on.fillna(False).to_numpy(bool)
gates = [("category", 7, 7), ("shop and category", 28, 28)] if sys.argv[3] == "choose" else [tuple(int(x) if x.isdigit() else x for x in sys.argv[4].split(","))]
for scope, w, k in gates:
    q = corrected(scope, w, k)
    for margin in ((0, .02, .04) if sys.argv[3] == "choose" else (float(sys.argv[5]),)):
        on = gated(q, margin); e = np.abs(np.round(np.where(on, q, f.p)) - f.y)
        better = f[f.set == "China"].assign(d=e - base).groupby("net").d.sum()
        print(f"{scope + f', {w} days, margin {margin:.0%}':<40}" + "".join(f"{e[f.set == n].sum() / base[f.set == n].sum() - 1:>13.2%} ({on[f.set == n].mean():>3.0%})" for n in names) + f"   China better in {(better < 0).sum()}/{len(better)}", flush=True)
