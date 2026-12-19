"""Round 6: the best forecast possible on your six demo stores, rebuilt from the demo generator's own settings
(src/scripts/seed_demo.js: store size, daily rhythm, store weekend factor; sunny hours unknown in advance),
next to v9 (lab twin), by day. The generator's hours start when the seed ran, the model's at the snapshot's
minute, so each model hour mixes two generator hours."""
import os, sys, json, pickle
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); RESEARCH = os.path.dirname(HERE)
BASE = {"beverages": 12, "snacks": 9, "essentials": 10}
RHYTHM = [0.4, 0.3, 0.25, 0.25, 0.3, 0.4, 0.55, 0.85, 1.05, 1.0, 0.9, 0.85, 0.95, 0.9, 0.8, 0.85, 0.95, 1.2, 1.4, 1.35, 1.15, 0.85, 0.65, 0.5]
STORES = {"Koramangala Hub": (1.6, 1.35), "Indiranagar Hub": (1.3, 1.3), "HSR Layout Hub": (1.0, 1.15), "Jayanagar Hub": (0.9, 1.2),
          "Whitefield Hub": (1.1, 0.9), "Electronic City Hub": (0.6, 0.8)}
TZ = "Asia/Kolkata"
snap = json.load(open(os.path.join(RESEARCH, "dbsnap.json")))
names = {a["_id"]: a["name"] for a in snap["areas"]}
hub_ids = {k for k, v in names.items() if v in STORES}
last = max(pd.Timestamp(o["placedAt"]).value // 10**6 for o in snap["orders"] if o["areaId"] in hub_ids)
now = last + 1000            # packOrders keeps orders >= 1 s inside each window
HOUR = 3600_000

def lam_gen(store, cat, start_ms, sunny_factor):
    scale, wk = STORES[store]
    ts = pd.Timestamp(start_ms, unit="ms", tz="UTC").tz_convert(TZ)
    v = BASE[cat] * scale * RHYTHM[ts.hour] * (wk if ts.dayofweek >= 5 else 1.0)
    if cat == "beverages" and 11 <= ts.hour <= 17: v *= sunny_factor
    return v

def lam_model(store, cat, t, sunny_factor=1.0):
    """Expected units in the model's window [t - 1 h, t): overlap-weighted generator hours."""
    lo, hi = t - HOUR, t
    k0 = int(np.floor((now - hi) / HOUR)); out = 0.0
    for k in (k0 - 1, k0, k0 + 1):          # generator window k hours ago: [now-(k+1)h, now-kh)
        a, b = now - (k + 1) * HOUR, now - k * HOUR
        ov = max(0, min(b, hi) - max(a, lo))
        if ov > 0 and k >= 0: out += ov / HOUR * lam_gen(store, cat, a, sunny_factor)
    return out

d = pd.read_csv(os.path.join(RESEARCH, "dv", "DB", "db.csv")); te = d[d.split == "test"].copy()
F = pickle.load(open(os.path.join(RESEARCH, "dv", "r6", "DB.pkl"), "rb"))[0]; T = F["test"]
sys.path.insert(0, HERE); from post import choose, calm
a, c, _ = choose(F["val48"], ~F["val48"]["s"])
te["v9"] = np.maximum(0, np.floor(np.where(T["s"], T["sur"], calm(T, a, c)) + 0.5))
m = te.areaName.isin(list(STORES)) & (te.t <= now)
te = te[m].copy()
for sf, col in ((1.0, "oracle"), (1.0875, "oracle_mean")):
    te[col] = [np.floor(lam_model(s, c_, t, sf) + 0.5) for s, c_, t in zip(te.areaName, te.category, te.t)]
te["day"] = pd.to_datetime(te.t - HOUR, unit="ms", utc=True).dt.tz_convert(TZ).dt.strftime("%a %d")
acc = lambda g, col: 1 - (g[col] - g.label).abs().sum() / g.label.sum()
print(f"six demo stores, {len(te)} rows: v9 {acc(te, 'v9')*100:.2f}  generator oracle {acc(te, 'oracle')*100:.2f}  (sunny as mean {acc(te, 'oracle_mean')*100:.2f})"
      f"  plain normal level {acc(te.assign(p=np.floor(te.profileDemand + 0.5)), 'p')*100:.2f}")
print(te.groupby("day", sort=False).apply(lambda g: pd.Series({"n": len(g), "v9": acc(g, "v9"), "oracle": acc(g, "oracle"),
      "normal": acc(g.assign(p=np.floor(g.profileDemand + 0.5)), "p")}), include_groups=False).round(3).to_string())
print(te.groupby("areaName").apply(lambda g: pd.Series({"v9": acc(g, "v9"), "oracle": acc(g, "oracle"),
      "normal_vs_true": (g.profileDemand.sum() / g.oracle.sum())}), include_groups=False).round(3).to_string())
te[["area", "areaName", "category", "t", "label", "oracle", "oracle_mean", "v9", "day"]].to_csv(os.path.join(RESEARCH, "dv", "r6", "demo_oracle.csv"), index=False)
