"""Round 9, step 6: whole-day forecasts, made one and two days ahead.

    python r9/daily.py <r9 folder>

A shared model corrects the app's own daily forecast (src/engine/dailyForecast.js).
Every score is for cities AND weeks the model never saw: it is taught on other
cities in the other half of the season, so it can't have met that holiday or
that week's weather anywhere.
"""
import json
import sys
from pathlib import Path

import lightgbm as lgb
import numpy as np

HOLIDAYS = [7, 8, 9, 34, 35, 36, 37, 38, 72, 73, 74]
PARAMS = dict(objective="regression_l1", learning_rate=0.04, num_leaves=12, min_data_in_leaf=200, lambda_l2=5, feature_fraction=0.8, bagging_fraction=0.8, bagging_freq=1,
              max_bin=127, num_threads=6, verbose=-1, seed=0, deterministic=True)
ROUNDS = 250


def weekday_factors(x):
    """dailyForecast.js weekdayFactors along the last axis."""
    n = x.shape[-1]
    out = np.ones(x.shape[:-1] + (7,))
    for w in range(7):
        r = []
        for d in range(w, n, 7):
            a = max(0, min(d - 3, n - 7)); usual = x[..., a:a + 7].mean(-1)
            r.append(np.where(usual > 0, x[..., d] / np.maximum(usual, 1e-9), np.nan))
        with np.errstate(all="ignore"): out[..., w] = np.nan_to_num(np.nanmean(r, 0), nan=1.0)
    return out


def app_forecast(h, ahead):
    """h: [store, category, day], complete days. The same as forecastDay()."""
    n = h.shape[-1]; target = (n - 1 + ahead) % 7
    w = 0.5 ** ((n - 1 - np.arange(n)) / 14)
    all_days = weekday_factors(h.sum((0, 1)))[np.arange(n) % 7]
    return (h * w / np.where(all_days > 0, all_days, 1)).sum(-1) / w.sum() * weekday_factors(h.sum(0))[:, target][None]


HISTORY = ["logB", "r1", "r3", "r7", "rw1", "rw2", "store1", "net1", "net3", "weekend", "ahead"]
DAYS, WEATHER, PRICES, MONTH = ["dayOff", "offVsUsual", "holiday", "toHoliday", "afterHoliday", "holidayInHistory"], ["temp", "tempVsWeek", "rain", "rainVsWeek"], ["discountVsUsual", "campaignVsUsual"], ["dayOfMonth"]


def rows(units, ctx, ahead, first_weekday=3):
    """One row per network, store, category and target day. Without ctx, sales history only.
    first_weekday: weekday of day 0, Monday = 0 (28 March 2024 was a Thursday)."""
    N, S, C, D = units.shape
    out = []
    hol = np.isin(np.arange(D + 20), HOLIDAYS).astype(float)
    for t in range(14 + ahead - 1, D):
        last = t - ahead  # the last complete day
        lo = max(0, last - 27); h = units[..., lo:last + 1]
        B = np.stack([app_forecast(h[i], ahead) for i in range(N)])
        b = np.maximum(B, 3)
        past = lambda k: units[..., last - k + 1:last + 1].mean(-1)
        week = past(7); wk = np.maximum(week, 3)
        x = ctx
        f = dict(
            logB=np.log(b), r1=units[..., last] / wk, r3=past(3) / wk, r7=week / b, rw1=units[..., t - 7] / b, rw2=units[..., t - 14] / b if t >= 14 else np.ones_like(b),
            store1=np.broadcast_to((units[..., last].sum(2) / np.maximum(week.sum(2), 3))[..., None], b.shape),
            net1=np.broadcast_to((units[..., last].sum(1) / np.maximum(week.sum(1), 3))[:, None], b.shape),
            net3=np.broadcast_to((past(3).sum(1) / np.maximum(week.sum(1), 3))[:, None], b.shape),
            weekend=np.full(b.shape, (t + first_weekday) % 7 >= 5), ahead=np.full(b.shape, ahead),
        )
        if x is not None: f.update(
            dayOff=x["holiday_flag"][..., t], offVsUsual=x["holiday_flag"][..., t] - np.stack([x["holiday_flag"][..., t - 7], x["holiday_flag"][..., t - 14]]).mean(0),
            holiday=np.full(b.shape, hol[t]), toHoliday=np.full(b.shape, min([a - t for a in HOLIDAYS if a >= t], default=9)).clip(0, 9),
            afterHoliday=np.full(b.shape, min([t - a for a in HOLIDAYS if a <= t], default=9)).clip(0, 9), holidayInHistory=np.full(b.shape, hol[max(0, last - 6):last + 1].mean()),
            temp=x["avg_temperature"][..., t], tempVsWeek=x["avg_temperature"][..., t] - x["avg_temperature"][..., last - 6:last + 1].mean(-1),
            rain=x["precpt"][..., t], rainVsWeek=x["precpt"][..., t] - x["precpt"][..., last - 6:last + 1].mean(-1),
            discountVsUsual=x["discount"][..., t] - x["discount"][..., last - 13:last + 1].mean(-1), campaignVsUsual=x["activity_flag"][..., t] - x["activity_flag"][..., last - 13:last + 1].mean(-1),
            dayOfMonth=np.full(b.shape, int(str(np.datetime64("2024-03-28") + np.timedelta64(t, "D"))[-2:])),
        )
        ok = x["in_stock"][..., t, 8:22].mean(-1) >= 0.6 if x is not None else np.ones(b.shape, bool)
        net = np.broadcast_to(np.arange(N)[:, None, None], b.shape)
        out.append(dict(net=net[ok], t=np.full(ok.sum(), t), y=units[..., t][ok], b=b[ok], app=B[ok], lastWeek=units[..., t - 7][ok], **{k: np.asarray(v, float)[ok] for k, v in f.items()}))
    return {k: np.concatenate([o[k] for o in out]) for k in out[0]}


SETS = {"history only": [], "+ days off, holidays": DAYS, "+ weather": WEATHER, "+ discounts, campaigns": PRICES, "+ day of month": MONTH, "+ days off, weather, prices": DAYS + WEATHER + PRICES,
        "+ change in rain": ["rainVsWeek"], "+ change in rain, days off": ["rainVsWeek", "offVsUsual"]}

if __name__ == "__main__":
    folder = Path(sys.argv[1]); meta = json.loads((folder / "meta.json").read_text())
    units = np.fromfile(folder / "units.f32", np.float32).reshape(meta["shape"]).sum(-1).astype(float)
    ctx = dict(np.load(folder / "context.npz"))
    if not (folder / "daily.npz").exists():
        parts = [rows(units, ctx, a) for a in (1, 2)]
        np.savez(folder / "daily.npz", **{k: np.concatenate([p[k] for p in parts]) for k in parts[0]})
    d = dict(np.load(folder / "daily.npz"))
    city = np.array(meta["cities"])[d["net"]]; fold = np.searchsorted(np.unique(city), city) % 4; late = d["t"] >= 55
    y, b, w = d["y"], d["b"], d["b"]
    near = (d["toHoliday"] <= 1) | (d["holiday"] == 1); wet = d["rainVsWeek"] > 4; promo = d["discountVsUsual"] < -0.05
    print(f"{len(y)} forecasts; on or just before a holiday {near.mean():.0%}, much wetter {wet.mean():.0%}, new discounts {promo.mean():.0%}")
    def show(name, p):
        e = np.abs(np.round(p) - y); acc = lambda m: f"{1 - e[m].sum() / y[m].sum():.4f}"
        print(f"{name:<30}next day {acc(d['ahead'] == 1)}  day after {acc(d['ahead'] == 2)}  holidays {acc(near)}  wetter {acc(wet)}  discounts {acc(promo)}", flush=True)
    show("same day last week", d["lastWeek"]); show("the app's daily forecast", d["app"])
    only = sys.argv[2:]
    for name, extra in SETS.items():
        if only and name not in only: continue
        X, p = np.column_stack([d[c] for c in HISTORY + extra]), np.zeros(len(y))
        for f in range(4):
            for half in (False, True):
                tr, te = (fold != f) & (late != half), (fold == f) & (late == half)
                p[te] = np.clip(lgb.train(PARAMS, lgb.Dataset(X[tr], (y / b)[tr].clip(0, 5), weight=w[tr]), ROUNDS).predict(X[te]), 0.2, 4) * b[te]
        show(name, p)
