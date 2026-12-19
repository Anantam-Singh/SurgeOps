"""Round 3: learning curves. Does more training data help (variance-limited model) or not
(bias- or noise-limited)? Train/test MAE vs (a) days of history, (b) number of rows."""
import json, os
from sklearn.ensemble import ExtraTreesRegressor
from common import FEATS
from models import Sk, GLM, hgb, rf_prod
from runner import evaluate, Avg

BIG = ["big1", "big2", "big3"]
et = lambda: Sk(ExtraTreesRegressor(300, min_samples_leaf=5, max_features=0.8, random_state=0, n_jobs=1))
models = {
    "Random forest v4 (700-row cap)": lambda: Sk(rf_prod(), cap=700),
    "Random forest (all rows)": lambda: Sk(rf_prod()),
    "Poisson GLM": lambda: GLM(),
    "HGB absolute": lambda: Sk(hgb("absolute_error")),
    "Extra trees": et,
    "Ensemble (GLM+HGB+ET)": lambda: Avg([GLM(), Sk(hgb("absolute_error")), et()]),
}
out = {"byDays": {}, "byRows": {}}
for days in [1, 2, 3, 5, 7, 10, 14, 21]:
    res = evaluate(models, BIG, lookback=days)
    out["byDays"][days] = res
    print(f"days {days:>2} rows {res['Poisson GLM']['trainRows']:>5}: " +
          " | ".join(f"{n.split(' (')[0][:14]} {r['mae']:.3f}/{r['trainMae']:.3f}" for n, r in res.items()), flush=True)
for n_rows in [100, 200, 400, 700, 1000, 1500, 2000, 2880]:
    res = evaluate(models, [f"s{s}" for s in [1, 2, 3, 4, 5]], lookback=5, sample=n_rows)
    out["byRows"][n_rows] = res
    print(f"rows {n_rows:>5}: " + " | ".join(f"{n.split(' (')[0][:14]} {r['mae']:.3f}/{r['trainMae']:.3f}" for n, r in res.items()), flush=True)
os.makedirs("results", exist_ok=True)
json.dump(out, open("results/bench3.json", "w"), indent=1, default=float)
