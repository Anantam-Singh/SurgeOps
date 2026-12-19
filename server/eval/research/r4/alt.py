"""Alternative model families on the same v7 rows, each also tried on the ratio target (y / normal)."""
import os, sys, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from ratio import base
from sklearn.ensemble import RandomForestRegressor, ExtraTreesRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline

class Profile:
    """No learning: forecast the store's normal level for the hour (festivals included)."""
    def fit(self, tr): return self
    def predict(self, te): return te.profileDemand.to_numpy(float)

class Persist:
    """Last hour scaled to this hour's normal (a surge-chasing naive forecast)."""
    def fit(self, tr): return self
    def predict(self, te): return te.profileDemand.to_numpy(float) * np.clip(te.recentVsProfile.to_numpy(float), 0, 5)

def ratio_wrap(est_factory, weighted=True):
    class M:
        def fit(self, tr):
            b = base(tr); sw = lab.recency(tr)
            self.e = est_factory()
            X = tr[lab.F14].to_numpy(float)
            if weighted:
                try: self.e.fit(X, tr.label / b, sample_weight=sw * b)
                except (TypeError, ValueError): self.e.fit(X, tr.label / b)
            else: self.e.fit(X, tr.label / b)
            return self
        def predict(self, te): return self.e.predict(te[lab.F14].to_numpy(float)) * base(te)
    return M

def units_wrap(est_factory):
    class M:
        def fit(self, tr):
            self.e = est_factory(); X = tr[lab.F14].to_numpy(float)
            try: self.e.fit(X, tr.label, sample_weight=lab.recency(tr))
            except (TypeError, ValueError): self.e.fit(X, tr.label)
            return self
        def predict(self, te): return self.e.predict(te[lab.F14].to_numpy(float))
    return M

rf = lambda: RandomForestRegressor(n_estimators=200, min_samples_leaf=10, max_features=0.5, n_jobs=2, random_state=0)
et = lambda: ExtraTreesRegressor(n_estimators=200, min_samples_leaf=10, max_features=0.7, n_jobs=2, random_state=0)
mlp = lambda: make_pipeline(StandardScaler(), MLPRegressor(hidden_layer_sizes=(32, 16), alpha=1e-2, max_iter=600, early_stopping=True, random_state=0))
variants = {
    "Profile only (no learning)": Profile,
    "Last hour vs normal, carried": Persist,
    "Random forest, units": units_wrap(rf),
    "Random forest, ratio": ratio_wrap(rf),
    "Extra trees, ratio": ratio_wrap(et),
    "Neural net (MLP), units": units_wrap(mlp),
    "Neural net (MLP), ratio": ratio_wrap(mlp),
}
if __name__ == "__main__":
    seeds = "s1,s2,s3,s4,s5".split(",")
    import os
    out = json.load(open(res_path(f"alt.json"))) if os.path.exists(res_path("alt.json")) else {}
    only = sys.argv[1].split("|") if len(sys.argv) > 1 else list(variants)
    for name in only:
        M = variants[name]
        te, p = run(M, seeds, n_jobs=5)
        r = score(te, p); out[name] = r
        print(f"{name:<32} {fmt(r)}", flush=True)
        json.dump(out, open(res_path(f"alt.json"), "w"), default=float)
    json.dump(out, open(res_path(f"alt.json"), "w"), default=float)
