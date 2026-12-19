import sys, json, pickle, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
parts = pickle.load(open(os.path.join(RESEARCH, "dv", "parts_s1-s2-s3-s4-s5.pkl"), "rb"))
te = pd.concat([x[0] for x in parts]); med, sur, glm = (np.concatenate([x[i] for x in parts]) for i in (1, 2, 3))
prof = te.profileDemand.to_numpy(float); ratio = te.recentVsProfile.to_numpy(float)
calm = {"prof": prof, "0.3g 0.1l 0.6p": 0.3 * med + 0.1 * glm + 0.6 * prof, "0.5g 0.5l": 0.5 * med + 0.5 * glm, "0.5g 0.5p": 0.5 * med + 0.5 * prof}
res = {}
for cn, c in calm.items():
    for sw in (1.3, 1.4, 1.5, 1.75, 2.0):
        for ws in (0.6, 0.8, 1.0):
            pred = np.where(ratio >= sw, ws * sur + (1 - ws) * glm, c)
            res[f"{cn} | switch {sw} surge w {ws}"] = score(te, pred)
for k in sorted(res, key=lambda k: -res[k]["acc"])[:12]: print(f"{k:<38} {fmt(res[k])}")
print(); [print(f"{k:<38} {fmt(res[k])}") for k in res if "switch 1.5 surge w 1.0" in k]
json.dump(res, open(res_path(f"blend2.json"), "w"), default=float)
