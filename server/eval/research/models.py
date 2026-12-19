"""Candidate model families, all behind one fit(train_df) -> predict(test_df) interface."""
import numpy as np
from sklearn.ensemble import (RandomForestRegressor, ExtraTreesRegressor, GradientBoostingRegressor,
                              HistGradientBoostingRegressor)
from sklearn.linear_model import Ridge, PoissonRegressor
from sklearn.neighbors import KNeighborsRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.svm import SVR
from sklearn.tree import DecisionTreeRegressor
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from common import FEATS

PROFILE_FLOOR = 0.05


class Naive:
    def __init__(self, col): self.col = col
    def fit(self, tr): return self
    def predict(self, te): return te[self.col].to_numpy(float)


class Sk:
    """Plain sklearn regressor on a feature list (optionally capped to n sampled rows, like production)."""
    def __init__(self, est, feats=FEATS, cap=None, seed=0):
        self.est, self.feats, self.cap, self.seed = est, feats, cap, seed
    def fit(self, tr):
        if self.cap and len(tr) > self.cap:
            tr = tr.sample(self.cap, random_state=self.seed)
        self.est.fit(tr[self.feats].to_numpy(float), tr.label.to_numpy(float))
        return self
    def predict(self, te): return self.est.predict(te[self.feats].to_numpy(float))


class Offset:
    """Learns demand / profileDemand with Poisson loss weighted by the profile: identical to
    a Poisson model with log(profile) as a fixed offset. The model only has to learn the
    multiplicative correction (surge carry-over, festival, weekend...) on top of the profile."""
    def __init__(self, est, feats=FEATS):
        self.est, self.feats = est, feats
    def _prof(self, df): return np.maximum(df.profileDemand.to_numpy(float), PROFILE_FLOOR)
    def fit(self, tr):
        w = self._prof(tr)
        self.est.fit(tr[self.feats].to_numpy(float), tr.label.to_numpy(float) / w, sample_weight=w)
        return self
    def predict(self, te): return self._prof(te) * self.est.predict(te[self.feats].to_numpy(float))


def glm_design(df, extra=False):
    """Log-linear design for a Poisson GLM: multiplicative demand becomes additive."""
    hour = df.hourOfDay.to_numpy(float)
    cat = df.categoryIndex.to_numpy(int)
    cols = [
        np.log(df.profileDemand.to_numpy(float) + 0.5),
        np.log(df.recentVsProfile.to_numpy(float)),
        np.log1p(df.recentVelocity.to_numpy(float)),
        np.log1p(df.sameHourMedian.to_numpy(float)),
        np.log(df.festivalMultiplier.to_numpy(float)),
        np.log(df.weatherMultiplier.to_numpy(float)),
        df.isWeekend.to_numpy(float),
        np.sin(2 * np.pi * hour / 24), np.cos(2 * np.pi * hour / 24),
    ] + [(cat == k).astype(float) for k in range(3)]
    if extra:
        cols += [np.log(df.ratio2.to_numpy(float)), np.log(df.otherCatRatio1.to_numpy(float)),
                 np.log1p(df.lag2.to_numpy(float)), np.log1p(df.lag24.to_numpy(float))]
    return np.column_stack(cols)


class GLM:
    def __init__(self, alpha=1e-4, extra=False):
        self.est, self.extra = PoissonRegressor(alpha=alpha, max_iter=1000), extra
    def fit(self, tr):
        self.est.fit(glm_design(tr, self.extra), tr.label.to_numpy(float)); return self
    def predict(self, te): return self.est.predict(glm_design(te, self.extra))


class Blend:
    def __init__(self, inner, w): self.inner, self.w = inner, w
    def fit(self, tr): self.inner.fit(tr); return self
    def predict(self, te):
        return (1 - self.w) * self.inner.predict(te) + self.w * te.profileDemand.to_numpy(float)


def scaled(est): return make_pipeline(StandardScaler(), est)


def rf_prod(cap=700, seed=0):
    # Closest sklearn twin of production v4: 60 bagged trees, 80% of features per split,
    # depth 16, nodes with < 10 rows are not split.
    return RandomForestRegressor(n_estimators=60, max_features=0.8, max_depth=16, min_samples_split=10,
                                 bootstrap=True, random_state=seed, n_jobs=1)


def hgb(loss="squared_error", **kw):
    params = dict(max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=20,
                  l2_regularization=1.0, early_stopping=False, random_state=0)
    params.update(kw)
    return HistGradientBoostingRegressor(loss=loss, **params)


def catalog(seed=0):
    """name -> (family, factory). Factories so every fold gets a fresh model."""
    return {
        "Last hour (naive)": ("Baseline", lambda: Naive("recentVelocity")),
        "5-day same-hour median (naive)": ("Baseline", lambda: Naive("median5d")),
        "Profile formula (no learning)": ("Baseline", lambda: Naive("profileDemand")),
        "Linear regression (Ridge)": ("Linear", lambda: Sk(scaled(Ridge(alpha=1.0)))),
        "Poisson GLM (log-linear)": ("Linear", lambda: GLM()),
        "k-nearest neighbours (k=20)": ("Instance", lambda: Sk(scaled(KNeighborsRegressor(20, weights="distance")))),
        "Support vector regression (RBF)": ("Kernel", lambda: Sk(scaled(SVR(C=10, epsilon=0.5)))),
        "Single decision tree": ("Tree", lambda: Sk(DecisionTreeRegressor(min_samples_leaf=10, random_state=seed))),
        "Random forest v4 (700 rows, current)": ("Bagging", lambda: Sk(rf_prod(seed=seed), cap=700, seed=seed)),
        "Random forest v4 + 40% blend (prod)": ("Bagging", lambda: Blend(Sk(rf_prod(seed=seed), cap=700, seed=seed), 0.4)),
        "Random forest (all rows)": ("Bagging", lambda: Sk(rf_prod(seed=seed))),
        "Extra trees (all rows)": ("Bagging", lambda: Sk(ExtraTreesRegressor(300, min_samples_leaf=5, max_features=0.8, random_state=seed, n_jobs=1))),
        "Gradient boosting (classic)": ("Boosting", lambda: Sk(GradientBoostingRegressor(n_estimators=300, learning_rate=0.05, max_depth=4, min_samples_leaf=20, subsample=0.8, random_state=seed))),
        "Hist. gradient boosting (squared)": ("Boosting", lambda: Sk(hgb())),
        "Hist. gradient boosting (Poisson)": ("Boosting", lambda: Sk(hgb("poisson"))),
        "Hist. gradient boosting (absolute)": ("Boosting", lambda: Sk(hgb("absolute_error"))),
        "Boosting on profile offset (Poisson)": ("Boosting", lambda: Offset(hgb("poisson"))),
        "Neural network (MLP 64-32)": ("Neural", lambda: Sk(scaled(MLPRegressor((64, 32), alpha=1e-3, learning_rate_init=1e-3, max_iter=800, early_stopping=True, random_state=seed)))),
    }
