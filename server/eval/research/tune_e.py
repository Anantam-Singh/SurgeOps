import os, sys, json, itertools
os.environ["LAB_DATA"] = "dv/" + sys.argv[1]
import numpy as np
from lab import V5, run, score, fmt
seeds = sys.argv[2].split(",")

class T(V5):
    def __init__(self, switch, w, ws):
        self.switch, self.w, self.ws = switch, w, ws
    def predict(self, te):
        a, b = self.parts(te)
        surging = te.recentVsProfile.to_numpy(float) >= (self.switch or 1e9)
        w = np.where(surging, self.ws, self.w)
        return w * a + (1 - w) * b

out = {}
import os as _os
GRID = eval(_os.environ.get("GRID", "[(None, .5, .5), (1.3, .5, .5), (1.5, .5, .5), (2.0, .5, .5), (1.5, .6, .6), (1.5, .4, .4), (1.5, .5, .7), (1.5, .5, .3), (1.5, .6, .5)]"))
for switch, w, ws in GRID:
    te, p = run(lambda: T(switch, w, ws), seeds)
    k = f"switch {switch} w {w} wSurge {ws}"
    out[k] = score(te, p)
    print(f"{k:<32} {fmt(out[k])}", flush=True)
json.dump(out, open(f"results/v6/tune_{sys.argv[1]}_{'-'.join(seeds)}.json", "w"), default=float, indent=1)
