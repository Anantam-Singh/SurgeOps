"""Round 10: whole-day units for r10/live.js, with daily models that never saw them.

    python r10/export_days.py <r9 folder> <r8 folder> <r10 folder>
"""
import json
import sys
from pathlib import Path

import numpy as np

from common import AUTUMN, HISTORY, load, splits, teach
sys.path.insert(0, str(Path(__file__).parents[1] / "r9"))
from outside import daily_units


def export(model):
    trees = []
    for info in model.dump_model()["tree_info"]:
        nodes = []
        def add(n):
            k = len(nodes); nodes.append(None)
            if "leaf_value" in n: nodes[k] = {"value": n["leaf_value"]}
            else: l, r = add(n["left_child"]), add(n["right_child"]); nodes[k] = {"feature": n["split_feature"], "threshold": n["threshold"], "left": l, "right": r}
            return k
        add(info["tree_structure"]); trees.append(nodes)
    return {"options": {"loss": "absolute"}, "baseline": 0, "trees": trees, "gains": []}


r9, out = Path(sys.argv[1]), Path(sys.argv[3]); meta = json.loads((r9 / "meta.json").read_text()); d = load(r9, out)
u = np.fromfile(r9 / "units.f32", np.float32).reshape(meta["shape"]).sum(-1); stock = np.load(r9 / "context.npz")["in_stock"][..., 8:22].mean(-1) >= .6
group = np.searchsorted(np.unique(meta["cities"]), meta["cities"]) % 4
china = [s for s in splits(d, "confirm") if s[0] == "China"]; us = [s for s in splits(d, "confirm") if s[0] != "China"][0]
models = [export(teach(s[1], s[2], HISTORY)) for s in china] + [export(teach(us[1], us[2], HISTORY))]  # [taught on late weeks, on early weeks, for the US autumn]
cases = [dict(name=f"China {i}", firstWeekday=4, days=u[i].transpose(2, 0, 1).round(2).tolist(), counts=stock[i].transpose(2, 0, 1).tolist(), model=m, **{"from": a, "to": b}) for i in np.flatnonzero(group >= 2) for m, a, b in ((0, 30, 55), (1, 55, 97))]
y = daily_units(f"{sys.argv[2]}/orders.csv.gz", 364)[0].transpose(2, 0, 1)
cases.append(dict(name="US year", firstWeekday=1, days=y.tolist(), counts=None, model=2, **{"from": AUTUMN, "to": 364}))
(out / "days.json").write_text(json.dumps({"models": models, "cases": cases}))
