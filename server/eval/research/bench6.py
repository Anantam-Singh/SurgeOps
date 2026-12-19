"""Round 6: training-data experiments on the REAL (MongoDB) history.
Does adding a large synthetic dataset to the store's own history help? The synthetic world
and the demo stores come from different generators, so this is an honest transfer test."""
import json, os, sys
import numpy as np
import pandas as pd
from common import load, score, TUNE_SEEDS, FEATS
from models import Sk, GLM, hgb, rf_prod, Blend
from runner import Avg

P = json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}
CAT = {"beverages": 0, "snacks": 1, "essentials": 2}


def prep(df):
    df = df.copy()
    df["categoryIndex"] = df.category.map(CAT).fillna(3)
    return df


db = prep(load("db"))
tr_db, te_db = db[db.split == "train"], db[db.split == "test"]
synth = pd.concat([prep(load(f"s{s}")).query("split == 'train' and origin == 13") for s in TUNE_SEEDS])
mean_by_area = tr_db.groupby("area").label.mean()
spike = te_db.label.to_numpy() > np.maximum(20, 10 * te_db.area.map(mean_by_area).fillna(0).to_numpy())
calm = te_db[~spike]

ens = lambda: Avg([Sk(hgb("absolute_error", **P)), GLM()])
variants = {
    "v4 twin (RF 700 rows + 40% blend), store history only": (lambda: Blend(Sk(rf_prod(), cap=700), 0.4), tr_db),
    "Ensemble, store history only": (ens, tr_db),
    "Ensemble, synthetic data only": (ens, synth),
    "Ensemble, store history + synthetic": (ens, pd.concat([tr_db, synth])),
    "Ensemble, store history + 25% sample of synthetic": (ens, pd.concat([tr_db, synth.sample(frac=0.25, random_state=0)])),
}
out = {}
for name, (make, train) in variants.items():
    m = make().fit(train)
    full, quiet = score(te_db, m.predict(te_db)), score(calm, m.predict(calm))
    out[name] = {"trainRows": len(train), "all": full, "withoutSpikes": quiet}
    print(f"{name:<55} rows {len(train):>6} | all hours MAE {full['mae']:.3f} acc {full['acc']:.3f} | without bursts MAE {quiet['mae']:.3f} acc {quiet['acc']:.3f} r2 {quiet['r2']:.3f}")
print(f"test rows {len(te_db)}, burst hours {spike.sum()}")
os.makedirs("results", exist_ok=True)
json.dump(out, open("results/bench6.json", "w"), indent=1, default=float)
