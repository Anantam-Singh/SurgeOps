"""Round 2 (tuning seeds only): richer feature set, median forecasts, ensembles."""
import json, os
from sklearn.ensemble import ExtraTreesRegressor
from common import FEATS, EXTRA, TUNE_SEEDS
from models import Sk, Offset, GLM, hgb, Blend, Naive
from runner import evaluate, show, PoissonMedian, Avg

D = [f"s{s}" for s in TUNE_SEEDS]
F2 = FEATS + EXTRA
et = lambda feats: Sk(ExtraTreesRegressor(300, min_samples_leaf=5, max_features=0.8, random_state=0, n_jobs=1), feats)

f = {
    "GLM": lambda: GLM(),
    "GLM median": lambda: PoissonMedian(GLM()),
    "GLM +extra": lambda: GLM(extra=True),
    "GLM +extra median": lambda: PoissonMedian(GLM(extra=True)),
    "HGB abs": lambda: Sk(hgb("absolute_error")),
    "HGB abs +extra": lambda: Sk(hgb("absolute_error"), F2),
    "Offset Poisson": lambda: Offset(hgb("poisson")),
    "Offset Poisson +extra": lambda: Offset(hgb("poisson"), F2),
    "Offset Poisson median": lambda: PoissonMedian(Offset(hgb("poisson"))),
    "Offset Poisson +extra median": lambda: PoissonMedian(Offset(hgb("poisson"), F2)),
    "Offset Poisson slow (lr .02, 150 it, leaf 50)": lambda: Offset(hgb("poisson", learning_rate=0.02, max_iter=150, min_samples_leaf=50)),
    "Offset Poisson slow +extra median": lambda: PoissonMedian(Offset(hgb("poisson", learning_rate=0.02, max_iter=150, min_samples_leaf=50), F2)),
    "ExtraTrees": lambda: et(FEATS),
    "ExtraTrees +extra": lambda: et(F2),
    "Avg(GLM, HGB abs, ET)": lambda: Avg([GLM(), Sk(hgb("absolute_error")), et(FEATS)]),
    "Avg(GLM, HGB abs, ET) +extra": lambda: Avg([GLM(), Sk(hgb("absolute_error"), F2), et(F2)]),
}
res = evaluate(f, D)
show(res)
os.makedirs("results", exist_ok=True)
json.dump(res, open("results/bench2.json", "w"), indent=1, default=float)
