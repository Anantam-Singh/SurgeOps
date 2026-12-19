"""The selected design in Python (reference for the JS implementation), plus the confidence formula."""
import numpy as np
from scipy.stats import nbinom, poisson
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import PoissonRegressor
from common import FEATS
from models import glm_design

DAY = 24 * 3600_000
ABS = dict(loss="absolute_error", learning_rate=0.03, max_leaf_nodes=8, min_samples_leaf=20, max_iter=400)
GLM_EXTRA_COLS = {"ratio2": lambda d: np.log(d.ratio2), "otherCatRatio1": lambda d: np.log(d.otherCatRatio1),
                  "lag2": lambda d: np.log1p(d.lag2), "lag3": lambda d: np.log1p(d.lag3), "lag24": lambda d: np.log1p(d.lag24)}


class Mix:
    """w_abs x absolute-loss boosting + (1 - w_abs) x Poisson GLM, recency-weighted (half-life days)."""
    def __init__(self, extra=("lag2", "ratio2"), w_abs=0.5, half=5):
        self.extra, self.w, self.half = extra, w_abs, half
    def design(self, d):
        base = glm_design(d)
        return np.column_stack([base] + [GLM_EXTRA_COLS[e](d).to_numpy(float) for e in self.extra]) if self.extra else base
    def fit(self, tr):
        sw = 0.5 ** ((tr.t.max() - tr.t.to_numpy(float)) / DAY / self.half) if self.half else None
        self.f = FEATS + list(self.extra)
        self.h = HistGradientBoostingRegressor(**ABS, l2_regularization=1.0, early_stopping=False, random_state=0).fit(tr[self.f].to_numpy(float), tr.label, sample_weight=sw)
        self.g = PoissonRegressor(alpha=1e-4, max_iter=1000).fit(self.design(tr), tr.label, sample_weight=sw)
        return self
    def predict(self, te):
        return self.w * self.h.predict(te[self.f].to_numpy(float)) + (1 - self.w) * self.g.predict(self.design(te))


def tol(mu):
    return np.maximum(2, 0.2 * mu)


def p_within(mu, phi):
    """P(|Y - round(mu)| <= tolerance) for Y ~ NegBin(mean mu, var mu + phi mu^2)."""
    f = np.maximum(0, np.round(mu))
    lo, hi = np.ceil(f - tol(f)), np.floor(f + tol(f))
    mu = np.maximum(mu, 1e-6)
    if phi <= 1e-9:
        return poisson.cdf(hi, mu) - poisson.cdf(lo - 1, mu)
    n = 1 / phi
    p = n / (n + mu)
    return nbinom.cdf(hi, n, p) - nbinom.cdf(lo - 1, n, p)
