import os, sys, json
name, seeds = sys.argv[1], sys.argv[2].split(",")
os.environ["LAB_DATA"] = f"dv/{name}"
import lab
from lab import V5, run, score, fmt, F14
feats = F14 + (sys.argv[3].split(",") if len(sys.argv) > 3 and sys.argv[3] else [])
class M(V5): pass
M.feats = feats
te, p = run(M, seeds)
r = score(te, p)
print(f"{name:<28} {fmt(r)}", flush=True)
os.makedirs("results/v6", exist_ok=True)
json.dump(r, open(f"results/v6/{name}_{'-'.join(seeds)}{'_'+sys.argv[3].replace(',','+') if len(sys.argv)>3 and sys.argv[3] else ''}.json", "w"), default=float)
