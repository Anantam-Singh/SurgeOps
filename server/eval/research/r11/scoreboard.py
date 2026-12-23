"""Round 11: every model in full, winners and losers alike.

    python r11/scoreboard.py <r11 folder> <r9 folder> <out folder> <model name | rule | shipped>
    python r11/scoreboard.py table <out folder>

Each model's cut-off is the one with the best average F1 on the choosing set;
the scores are from the confirming set and the US shops, which it never saw.
Models that depend on a random start are taught five times, from five starts.
"""
import csv
import json
import sys
import time
from pathlib import Path

import numpy as np
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

STARTS = {n: range(1, 6) for n in ("Random forest", "Extra trees", "Boosting (scikit-learn)", "Neural network", "Logistic regression")}
FIELDS = ["model", "data", "runs", "f1_lowest", "f1_highest", "cut", "hours", "surge_hours", "caught", "missed", "false_alarms", "correct_calm", "precision", "recall", "f1", "accuracy", "specificity", "balanced_accuracy",
          "roc_auc", "pr_auc", "brier", "recall_1_5_to_2x", "recall_2_to_3x", "recall_3x_up", "recall_5_plus_units", "recall_extra_units", "false_alarms_per_store_day", "train_seconds"]


def scores(d, a, flag, chance):
    t, m, extra = d.col(a, "surgeNow") > 0, d.col(a, "multiplier"), (d.col(a, "multiplier") - 1) * d.col(a, "true0")
    tp, fp, fn, tn = (int(v.sum()) for v in (t & flag, ~t & flag, t & ~flag, ~t & ~flag))
    p, r, s = tp / max(tp + fp, 1), tp / max(tp + fn, 1), tn / max(tn + fp, 1)
    part = lambda q: float(flag[t & q].mean()) if (t & q).any() else None
    days = len(a) / 24 / len(np.unique(d.col(a, "category")))
    out = dict(hours=len(a), surge_hours=tp + fn, caught=tp, missed=fn, false_alarms=fp, correct_calm=tn, precision=p, recall=r, f1=2 * p * r / max(p + r, 1e-9), accuracy=(tp + tn) / len(a),
               specificity=s, balanced_accuracy=(r + s) / 2, recall_1_5_to_2x=part(m < 2), recall_2_to_3x=part((m >= 2) & (m < 3)), recall_3x_up=part(m >= 3), recall_5_plus_units=part(extra >= 5),
               recall_extra_units=float((extra * (t & flag)).sum() / (extra * t).sum()), false_alarms_per_store_day=fp / days)
    if chance is not None: out.update(roc_auc=roc_auc_score(t, chance), pr_auc=average_precision_score(t, chance), brier=brier_score_loss(t, np.clip(chance, 0, 1)))
    return out


def run(folder, r9, out, name):
    from common import Data
    d = Data(folder, r9); choose = d.part("choose"); year = d.read("us-year"); test = {**d.part("confirm"), "US shops": year[d.col(year, "hour") >= 238 * 24]}
    if name in STARTS: X, y, w = d.teach("surgeNow", 60000)
    rows = []
    for start in STARTS.get(name, [None]): rows += once(d, choose, test, name, start, (X, y, w) if name in STARTS else None)
    Path(out).mkdir(exist_ok=True); Path(out, "".join(c for c in rows[0]["model"] if c.isalnum()) + ".json").write_text(json.dumps(rows))


def once(d, choose, test, name, start, taught):
    import lightgbm as lgb
    from common import best_cut
    from models import MODELS, weigh
    from size import params
    rows, took, cut = [], None, None
    if start is not None: np.random.seed(start) # scikit-learn draws from this
    if name == "rule": judge = lambda a: (d.col(a, "rule") > 0, None)
    else:
        X, y, w = taught or d.teach("surgeNow", 200000 if name == "shipped" else 60000); t0 = time.time()
        if name == "shipped": m = lgb.LGBMClassifier(**params(d.inputs, 250, 15, .06, True)).fit(X, y, sample_weight=w)
        else:
            m = MODELS[name]()
            if name == "Neural network": m.fit(*weigh(X, y, w))
            elif name == "Logistic regression": m.fit(X, y, logisticregression__sample_weight=w)
            else: m.fit(X, y, sample_weight=w)
        took = time.time() - t0; chance = lambda a: m.predict_proba(d.x(a))[:, 1]
        if name == "shipped":
            cut = "25% (10% if 4+ units)"
            def judge(a):
                s, n, u = chance(a), d.col(a, "normalNow"), d.col(a, "soldNow"); return (s >= np.where(u - n >= 4, .10, .25)) & (u > np.maximum(n, 2)), s
        else:
            c = best_cut([(d.col(a, "surgeNow") > 0, chance(a)) for a in choose.values()]); cut = f"{c:.0%}"
            def judge(a): s = chance(a); return s >= c, s
    label = {"rule": "Old rule", "shipped": "In the app: boosting, 250 trees of 15 leaves"}.get(name, name)
    for k, a in test.items(): rows.append(dict(model=label, data=k, cut=cut, train_seconds=took, **scores(d, a, *judge(a))))
    return rows


def average(runs):
    """Several runs of one model on one data set, as one row."""
    f = [r["f1"] for r in runs]; out = dict(model=runs[0]["model"], data=runs[0]["data"], runs=len(runs), f1_lowest=min(f), f1_highest=max(f))
    cuts = sorted({r["cut"] for r in runs if r["cut"]}); out["cut"] = f"{cuts[0]}-{cuts[-1]}" if len(cuts) > 1 else (cuts or [None])[0]
    for k in FIELDS[6:]:
        v = [r.get(k) for r in runs]; out[k] = None if None in v else v[0] if len(v) == 1 else round(np.mean(v)) if isinstance(v[0], int) else float(np.mean(v))
    return out


if __name__ == "__main__":
    if sys.argv[1] != "table": run(*sys.argv[1:5]); sys.exit()
    rows = []
    for f in sorted(Path(sys.argv[2]).glob("*.json")):
        all_runs = json.loads(f.read_text())
        for data in dict.fromkeys(r["data"] for r in all_runs): rows.append(average([r for r in all_runs if r["data"] == data]))
    with open(Path(sys.argv[2], "scoreboard.csv"), "w", newline="") as f:
        out = csv.DictWriter(f, FIELDS); out.writeheader()
        for r in rows: out.writerow({k: (round(v, 4) if isinstance(v, float) else v) for k, v in r.items()})
    pc = lambda v: "     -" if v is None else f"{100 * v:5.1f}%"
    for data in dict.fromkeys(r["data"] for r in rows):
        s = [r for r in rows if r["data"] == data]; print(f"\n{data}: {s[0]['hours']:,} hours, {s[0]['surge_hours']:,} of them surging")
        print(f"{'':46s}{'cut-off':>23s} precis. recall     F1  accur. specif. ROC-AUC PR-AUC  1.5-2x   2-3x    3x+  5+units  caught missed  false  /store-day  F1 over 5 starts")
        for r in sorted(s, key=lambda r: -r["f1"]):
            au = "      -      -" if r.get("roc_auc") is None else f"  {r['roc_auc']:.3f}  {r['pr_auc']:.3f}"
            print(f"{r['model']:46s}{r['cut'] or '-':>23s} {pc(r['precision'])} {pc(r['recall'])} {pc(r['f1'])} {pc(r['accuracy'])}  {pc(r['specificity'])}{au}  {pc(r['recall_1_5_to_2x'])} {pc(r['recall_2_to_3x'])} {pc(r['recall_3x_up'])}   {pc(r['recall_5_plus_units'])} {r['caught']:7,}{r['missed']:7,}{r['false_alarms']:7,} {r['false_alarms_per_store_day']:8.2f}" + (f"  {pc(r['f1_lowest'])} to {pc(r['f1_highest'])}" if r["runs"] > 1 else ""))
