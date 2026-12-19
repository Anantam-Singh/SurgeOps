"""Round 6: the summary files the decision log reads.
  python r6/summarize.py lab                       -> results/v10/pattern.json, lab_v9_vs_v10.json (v9 twin on the cached parts, r6/cache.py)
  python r6/summarize.py official <base> <new> <key> <out>
      <base>, <new>: folders holding s1 s2 s3 s42 v1 v2 v3/eval-report.json (eval/run.js --out; v* with --weekend-spread=0.15)
      -> results/v10/<out>.json: {world: {"v9": ..., <key>: ...}}"""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from post import load, acc, v9, RESEARCH
OUT = os.path.join(RESEARCH, "results", "v10")
SETS = {"Wsame": "Wsame", "Wvar": "Wvar", "DB": "DB", "DBal": "DBal"}
BASE = {"Wsame": "Wsame_robust", "Wvar": "Wvar_robust", "DB": "DB", "DBal": "DB_aligned"}

def lab():
    score = lambda name: acc(load(name), v9)
    pattern = {"base": {k: score(BASE[k]) for k in SETS}}
    for tag in ("p2z35poi", "p2z35est", "p2z25est"):
        pattern[tag] = {k: score(f"{k}_{tag}") for k in SETS}
    json.dump(pattern, open(os.path.join(OUT, "pattern.json"), "w"), indent=1)
    lab10 = {k: {"v9": pattern["base"][k], "v10": score(f"{k}_v10")} for k in SETS}
    json.dump(lab10, open(os.path.join(OUT, "lab_v9_vs_v10.json"), "w"), indent=1)
    print(json.dumps(lab10, indent=1))

def scores(path):
    f = json.load(open(os.path.join(path, "eval-report.json")))["forecast"]
    return dict(accuracy=f["model"]["forecastAccuracy"], mae=f["model"]["mae"], hitRate=f["model"]["withinTolerance"], r2=f["model"]["r2"],
                surgeMae=f["surgeHours"]["model"]["mae"], surgeBias=f["surgeHours"]["model"]["bias"], normalMae=f["normalHours"]["model"]["mae"],
                earlyWarningF1=f["earlyWarning"]["model"]["f1"])

def official(base, new, key, out):
    res = {w: {"v9": scores(os.path.join(base, w)), key: scores(os.path.join(new, w))} for w in ("s1", "s2", "s3", "s42", "v1", "v2", "v3")}
    json.dump(res, open(os.path.join(OUT, f"{out}.json"), "w"), indent=1)
    for w, r in res.items(): print(f"{w:<4} {r['v9']['accuracy']*100:.2f} -> {r[key]['accuracy']*100:.2f}")

if __name__ == "__main__":
    lab() if sys.argv[1] == "lab" else official(*sys.argv[2:6])
