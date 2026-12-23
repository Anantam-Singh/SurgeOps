"""Round 10, step 1: more inputs for the whole-day forecast, all from past complete days.

    python r10/build.py <r9 folder> <year folder (r8)> <seasons folder (r7)> <out folder>

The rows are round 9's (r9/daily.py), in the same order, with extra columns.
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parents[1] / "r9"))
from daily import HISTORY, app_forecast, rows, weekday_factors
from outside import daily_units


def ewma(x, half_life):
    n = x.shape[-1]; w = 0.5 ** ((n - 1 - np.arange(n)) / half_life)
    return (x * w).sum(-1) / w.sum()


def extra(units, ahead, first_weekday, keep=None):
    """Same loop and order as rows(). Sales are first divided by how that weekday usually sells."""
    N, S, C, D = units.shape; out = []
    for t in range(14 + ahead - 1, D):
        last = t - ahead; lo = max(0, last - 27); h = units[..., lo:last + 1]; n = h.shape[-1]; to = (n - 1 + ahead) % 7; dow = np.arange(n) % 7
        cat_f = np.stack([weekday_factors(h[i].sum(0)) for i in range(N)])  # [N, C, 7]
        all_f = np.stack([weekday_factors(h[i].sum((0, 1))) for i in range(N)])  # [N, 7]
        a = h / np.maximum(cat_f[..., dow], .2)[:, None]
        store = h.sum(2) / np.maximum(all_f[:, dow], .2)[:, None]; net = h.sum(1) / np.maximum(cat_f[..., dow], .2)
        lev = np.maximum(ewma(a, 14), 1); slev, nlev = np.maximum(ewma(store, 14), 1), np.maximum(ewma(net, 14), 1)
        B = np.maximum(np.stack([app_forecast(h[i], ahead) for i in range(N)]), 3); full = lambda v: np.broadcast_to(v, B.shape)
        same = h[..., to::7]; same = same[..., -4:]
        own = weekday_factors(h)[..., to]; sown = weekday_factors(h.sum(2))[..., to]
        f = dict(
            a1=a[..., -1] / lev, a2=a[..., -2] / lev, e2=ewma(a, 2) / lev, e5=ewma(a, 5) / lev, med7=np.median(a[..., -7:], -1) / lev, med14=np.median(a[..., -14:], -1) / lev,
            sd14=a[..., -14:].std(-1) / lev, zero14=(h[..., -14:] == 0).mean(-1), trend=a[..., -7:].mean(-1) / np.maximum(a[..., -14:-7].mean(-1), 1),
            ownDay=own / np.maximum(cat_f[..., to], .2)[:, None], storeDay=full((sown / np.maximum(all_f[:, to], .2)[:, None])[..., None]), catDay=full(cat_f[..., to][:, None]),
            same=same.mean(-1) / B, sameMed=np.median(same, -1) / B,
            s1=full((store[..., -1] / slev)[..., None]), s2=full((ewma(store, 2) / slev)[..., None]), n1=full((net[..., -1] / nlev)[:, None]), n2=full((ewma(net, 2) / nlev)[:, None]),
            weekday=np.full(B.shape, (t + first_weekday) % 7), share=lev / nlev[:, None], logStore=full(np.log(slev)[..., None]), days=np.full(B.shape, n), max14=a[..., -14:].max(-1) / lev,
        )
        ok = keep[..., t] if keep is not None else np.ones(B.shape, bool)
        shop = np.broadcast_to(np.arange(S)[None, :, None], B.shape); cat = np.broadcast_to(np.arange(C)[None, None], B.shape)
        out.append(dict(y2=units[..., t][ok], shop=shop[ok], cat=cat[ok], **{k: np.asarray(v, np.float32)[ok] for k, v in f.items()}))
    return {k: np.concatenate([o[k] for o in out]) for k in out[0]}


if __name__ == "__main__":
    r9, r8, r7, out = map(Path, sys.argv[1:5])
    meta = json.loads((r9 / "meta.json").read_text()); units = np.fromfile(r9 / "units.f32", np.float32).reshape(meta["shape"]).sum(-1).astype(float)
    stock = np.load(r9 / "context.npz")["in_stock"][..., 8:22].mean(-1) >= 0.6
    sets = {"china": (units, 3, stock), "year": (daily_units(r8 / "orders.csv.gz", 364), 0, None), **{s: (daily_units(r7 / f"{s}.csv.gz", 21), 0, None) for s in ("spring", "summer", "autumn")}}
    for name, (u, first, keep) in sets.items():
        old = dict(np.load(r9 / "daily.npz")) if name == "china" else None
        if old is None:
            p = [rows(u, None, a, first_weekday=first) for a in (1, 2)]; old = {k: np.concatenate([q[k] for q in p]) for k in p[0]}
        p = [extra(u, a, first, keep) for a in (1, 2)]; new = {k: np.concatenate([q[k] for q in p]) for k in p[0]}
        assert np.array_equal(old["y"], new.pop("y2")), name
        d = {k: old[k] for k in ["y", "b", "app", "lastWeek", "t", "net"] + HISTORY}; d.update(new)
        assert all(np.isfinite(v).all() for v in d.values()), name
        np.savez(out / f"{name}.npz", **d); print(name, u.shape, len(d["y"]), "rows, mean units", round(d["y"].mean(), 1), flush=True)
