"""Round 9, step 10: what do occasions do to a day's sales, and can it be used?

    python r9/occasions.py <r9 folder> <year folder (r8)>

US occasions of 2017 against the app's daily forecast. The usable part is
tested by leaving each occasion out: its effect is guessed from the others.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from daily import HISTORY
from outside import CATS, daily_units, features
from models import Lgb

OCC = {"2017-02-05": ("Super Bowl", "match"), "2017-04-16": ("Easter", "feast"), "2017-05-29": ("Memorial Day", "day off"), "2017-07-04": ("Independence Day", "feast"), "2017-09-04": ("Labor Day", "day off"),
       "2017-10-31": ("Halloween", "small"), "2017-02-14": ("Valentine's Day", "small"), "2017-11-23": ("Thanksgiving", "feast"), "2017-12-25": ("Christmas", "feast")}

if __name__ == "__main__":
    a = dict(np.load(f"{sys.argv[1]}/daily.npz")); Xa = np.column_stack([a[c] for c in HISTORY])
    units = daily_units(f"{sys.argv[2]}/orders.csv.gz", 364)
    d, X = features(units)
    # Out-of-time forecasts: each half of the year is forecast by a model that saw the other half and China.
    i = np.random.default_rng(0).permutation(len(a["y"]))[:50000]; half = d["t"] >= 182; p = np.zeros(len(d["y"]))
    for h in (False, True):
        tr = half != h
        w = np.concatenate([a["b"][i] / a["b"][i].sum(), d["b"][tr] / d["b"][tr].sum()])
        m = Lgb(150, num_leaves=6).fit(np.concatenate([Xa[i], X[tr]]), np.concatenate([a["y"][i] / a["b"][i], d["y"][tr] / d["b"][tr]]).clip(0, 5), w * len(w))
        p[~tr] = m.predict(X[~tr]) * d["b"][~tr]
    # The category of each row: features() lists store by category for every day.
    n = units.shape[1] * len(CATS); cat = np.tile(np.arange(len(CATS)), len(d["y"]) // len(CATS))
    f = pd.DataFrame(dict(t=d["t"], ahead=d["ahead"], cat=cat, y=d["y"], p=p))
    start = pd.Timestamp("2017-01-02"); f["occ"], f["kind"], f["to"] = "", "", 99
    for day, (name, kind) in OCC.items():
        t0 = (pd.Timestamp(day) - start).days
        for to in range(-1, 4):
            f.loc[f.t == t0 - to, ["occ", "kind", "to"]] = [name, kind, to]
    normal = f[f.occ == ""].y.sum() / f[f.occ == ""].p.sum()
    g = f[(f.occ != "") & (f.ahead == 1)].groupby(["occ", "to"])[["y", "p"]].sum()
    print("day's sales against forecast (1 = as forecast); columns: days before the occasion\n", (g.y / g.p / normal).unstack().round(2)[[3, 2, 1, 0, -1]].to_string())
    s = f[(f.occ == "Super Bowl") & (f.ahead == 1)].groupby(["cat", "to"])[["y", "p"]].sum(); s = (s.y / s.p).unstack().round(2)[[3, 2, 1, 0]]; s.index = CATS; print("\nSuper Bowl by category\n", s.to_string())
    near = f[(f.occ != "") & (f.to >= 0)].copy()
    def test(by, prior):
        q = []
        for occ, g in near.groupby("occ"):
            o = near[near.occ != occ].groupby(by)[["y", "p"]].sum()
            lift = ((o.y / normal + prior) / (o.p + prior)).rename("lift")
            q.append(g.join(lift, on=by).assign(lift=lambda x: x.lift.fillna(1)))
        q = pd.concat(q); e0, e1 = (q.y - q.p.round()).abs(), (q.y - (q.p * q.lift).round()).abs()
        r = pd.DataFrame(dict(occ=q.occ, a=e0, b=e1)).groupby("occ").sum()
        print(f"{'+'.join(by):<14} prior {prior:<5} accuracy {1 - e0.sum() / q.y.sum():.4f} -> {1 - e1.sum() / q.y.sum():.4f}; better on {(r.b < r.a).sum()} of {len(r)} occasions")
    print("\nusing the other occasions' effect")
    for by in (["to"], ["to", "cat"], ["kind", "to"], ["kind", "to", "cat"]):
        for prior in (500, 3000): test(by, prior)
    # What the app uses: every occasion together, pulled towards "no change" by 3000 units.
    # On the day itself US shops close or people have already shopped, so falls aren't carried over.
    g = near[near.kind != "small"].groupby(["kind", "to", "cat"])[["y", "p"]].sum()
    g = ((g.y / normal + 3000) / (g.p + 3000)).rename("lift").reset_index()
    effects = {k: {int(t): {CATS[int(r.cat)]: round(max(r.lift, 1.0) if t == 0 else r.lift, 2) for r in x.itertuples()} for t, x in q.groupby("to")} for k, q in g.groupby("kind")}
    path = Path(__file__).parents[3] / "data/occasion-effects.json"
    path.write_text(json.dumps(effects, indent=1) + "\n"); print("\n", json.dumps(effects))
