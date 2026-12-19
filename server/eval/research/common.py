"""Shared loading + scoring for the model benchmark (rolling-origin backtest)."""
import numpy as np
import pandas as pd
from pathlib import Path

DATA = Path(__file__).parent / "data"
HOUR = 3600_000
FEATS = ["hourOfDay", "dayOfWeek", "isWeekend", "categoryIndex", "areaUtilizationPct", "weatherMultiplier",
         "festivalMultiplier", "recentVelocity", "sameHourMedian", "expectedDemand", "profileDemand", "recentVsProfile"]
EXTRA = ["lag2", "lag3", "lag24", "ratio2", "otherCatRatio1"]
TUNE_SEEDS = [1, 2, 3, 4, 5]
HOLDOUT_SEED = 42
_cache = {}


def load(name):
    if name not in _cache:
        df = pd.read_csv(DATA / f"{name}.csv")
        df["ratio2"] = df["ratio2"].fillna(df["recentVsProfile"])
        df["otherCatRatio1"] = df["otherCatRatio1"].fillna(1.0)
        _cache[name] = df
    return _cache[name]


def folds(name, lookback_days=5):
    """Yields (origin, train_df, test_df) per rolling origin, train limited to the last `lookback_days`."""
    df = load(name)
    for origin, g in df.groupby("origin"):
        tr = g[g.split == "train"]
        te = g[g.split == "test"]
        cutoff = tr.t.max()
        tr = tr[tr.t > cutoff - lookback_days * 24 * HOUR]
        yield origin, tr, te


def score(test, pred):
    """Production-style metrics on rounded, non-negative forecasts."""
    y = test.label.to_numpy(float)
    p = np.maximum(0, np.round(pred))
    err = p - y
    mae = np.abs(err).mean()
    wape = np.abs(err).sum() / max(y.sum(), 1e-9)
    ss = ((y - y.mean()) ** 2).sum()
    out = {
        "n": len(y),
        "mae": mae,
        "rmse": np.sqrt((err ** 2).mean()),
        "bias": err.mean(),
        "acc": max(0, 1 - wape),
        "hit": (np.abs(err) <= np.maximum(2, 0.2 * y)).mean(),
        "r2": 1 - (err ** 2).sum() / ss if ss else np.nan,
    }
    if "isSurge" in test and test.isSurge.sum():
        s = test.isSurge.to_numpy(bool)
        out["surgeMae"] = np.abs(err[s]).mean()
        out["normalMae"] = np.abs(err[~s]).mean()
        out["surgeBias"] = err[s].mean()
        m5 = test.median5d.to_numpy(float)
        flag = (m5 > 0) & (p >= 1.5 * m5)
        tp = (flag & s).sum(); fp = (flag & ~s).sum(); fn = (~flag & s).sum()
        prec = tp / (tp + fp) if tp + fp else 0
        rec = tp / (tp + fn) if tp + fn else 0
        out["ewF1"] = 2 * prec * rec / (prec + rec) if prec + rec else 0
        out["ewPrec"], out["ewRec"] = prec, rec
    return out


def pooled(parts):
    """Combine per-fold (test_df, pred) pairs into one score."""
    test = pd.concat([t for t, _ in parts])
    pred = np.concatenate([p for _, p in parts])
    return score(test, pred)
