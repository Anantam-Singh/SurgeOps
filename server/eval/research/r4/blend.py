"""Three-way blend for calm hours: ratio booster, GLM, and the plain normal level (profile)."""
import sys, json, pickle, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from tune4 import fit_parts
from joblib import Parallel, delayed
seeds = sys.argv[1].split(",") if len(sys.argv) > 1 else "s1,s2,s3,s4,s5".split(",")
tag = "-".join(seeds)
pk = os.path.join(RESEARCH, "dv", f"parts_{tag}.pkl")
if os.path.exists(pk): parts = pickle.load(open(pk, "rb"))
else:
    parts = [x for xs in Parallel(n_jobs=5)(delayed(fit_parts)(s, {}, {}) for s in seeds) for x in xs]
    pickle.dump(parts, open(pk, "wb"))
te = pd.concat([x[0] for x in parts]); med, sur, glm = (np.concatenate([x[i] for x in parts]) for i in (1, 2, 3))
prof = te.profileDemand.to_numpy(float)
ratio = te.recentVsProfile.to_numpy(float)
res = {}
for sw in (1.5,):
    s = ratio >= sw
    for a in np.arange(0, 1.01, 0.1):
        for c in np.arange(0, 1.01 - a, 0.1):
            b = 1 - a - c
            pred = np.where(s, sur, a * med + b * glm + c * prof)
            res[f"gbm{a:.1f} glm{b:.1f} prof{c:.1f}"] = score(te, pred)
best = sorted(res, key=lambda k: -res[k]["acc"])[:8]
for k in ["gbm0.5 glm0.5 prof0.0", "gbm0.8 glm0.2 prof0.0", "gbm1.0 glm0.0 prof0.0", "gbm0.0 glm0.0 prof1.0"] + best:
    print(f"{k:<24} {fmt(res[k])}")
json.dump(res, open(res_path(f"blend_{tag}.json"), "w"), default=float)
