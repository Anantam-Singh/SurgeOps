"""Round 6: surge-hour forecasts scaled by how long the surge has run (1 hour vs 2+), from the cached parts."""
import os, sys, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from post import load, choose, calm, to_int, RESEARCH
out = {}
for name in ("Wsame_robust", "Wvar_robust", "DB", "DB_aligned"):
    folds = load(name)
    def run(k1, k2):
        num = den = 0
        for F in folds:
            V, T = F["val48"], F["test"]; a, c, _ = choose(V, ~V["s"])
            sur = T["sur"] * np.where(T["priorVsProfile"] >= 1.5, k2, k1)
            p = np.where(T["s"], sur, calm(T, a, c)); y = T["label"]
            num += np.abs(to_int(p) - y).sum(); den += y.sum()
        return 1 - num / den
    out[name] = {f"{k1}/{k2}": run(k1, k2) for k1, k2 in ((1, 1), (1.1, 1), (1.2, 1), (1, 1.1), (1, 1.2), (0.9, 1), (1, 0.9))}
    print(name, {k: round((v - out[name]["1/1"]) * 100, 2) for k, v in out[name].items()})
json.dump(out, open(os.path.join(RESEARCH, "results", "v10", "surge_scale.json"), "w"), indent=1)
