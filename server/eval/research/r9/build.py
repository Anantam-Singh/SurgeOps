"""Round 9, step 1: FreshRetailNet-50K at the level SurgeOps works at.

    python r9/build.py <folder with train.parquet and eval.parquet> <out folder>

Source: Dingdong-Inc/FreshRetailNet-50K on Hugging Face, CC BY 4.0,
arXiv:2505.16319. Hourly sales of 898 quick-delivery stores in 18 Chinese
cities, 28 March to 2 July 2024. Products are added up per store and category
(the five biggest), and stores of one city are grouped into networks of six.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

CATEGORIES, NETWORK, NETWORKS = [4, 20, 21, 16, 29], 6, 36

if __name__ == "__main__":
    data, out = Path(sys.argv[1]), Path(sys.argv[2])
    cols = ["city_id", "store_id", "first_category_id", "dt", "sale_amount", "discount", "holiday_flag", "activity_flag", "precpt", "avg_temperature", "hours_sale", "hours_stock_status"]
    parts = []
    for name in ("train", "eval"):
        t = pq.read_table(data / f"{name}.parquet", columns=cols, filters=[("first_category_id", "in", CATEGORIES)])
        hours = lambda c: t[c].combine_chunks().flatten().to_numpy(zero_copy_only=False).reshape(-1, 24).astype(np.float32)
        parts.append((t.drop(["hours_sale", "hours_stock_status"]).to_pandas(), hours("hours_sale"), hours("hours_stock_status")))
    import pandas as pd
    d = pd.concat([p[0] for p in parts], ignore_index=True)
    sale, empty = np.concatenate([p[1] for p in parts]), np.concatenate([p[2] for p in parts])
    days = sorted(d.dt.unique())
    size = d.groupby(["city_id", "store_id"]).sale_amount.sum().reset_index()
    nets = []
    for city, g in size.groupby("city_id"):
        ids = g.sort_values("sale_amount", ascending=False).store_id.tolist()
        nets += [(city, ids[i:i + NETWORK]) for i in range(0, len(ids) - NETWORK + 1, NETWORK)]
    total = size.set_index("store_id").sale_amount
    # The busiest networks, at most four per city, so one big city doesn't decide everything.
    nets.sort(key=lambda n: -total[n[1]].sum())
    chosen, per_city = [], {}
    for n in nets:
        if per_city.get(n[0], 0) < 4 and len(chosen) < NETWORKS:
            chosen.append(n); per_city[n[0]] = per_city.get(n[0], 0) + 1
    index = {s: (i, j) for i, (_, ids) in enumerate(chosen) for j, s in enumerate(ids)}
    keep = d.store_id.isin(index).to_numpy()
    d, sale, empty = d[keep], sale[keep], empty[keep]
    ij = np.array([index[s] for s in d.store_id])
    at = (ij[:, 0], ij[:, 1], d.first_category_id.map(CATEGORIES.index).to_numpy(), d.dt.map(days.index).to_numpy())
    shape = (len(chosen), NETWORK, len(CATEGORIES), len(days))
    # Amounts are published as units times a constant; one step is about 0.1.
    units, out_of_stock, count = np.zeros(shape + (24,)), np.zeros(shape + (24,)), np.zeros(shape)
    np.add.at(units, at, sale * 10); np.add.at(out_of_stock, at, empty); np.add.at(count, at, 1)
    daily = {}
    for name in ("discount", "activity_flag", "precpt", "avg_temperature", "holiday_flag"):
        x = np.zeros(shape); np.add.at(x, at, d[name].to_numpy(float)); daily[name] = (x / np.maximum(count, 1)).astype(np.float32)
    np.round(units).astype(np.float32).tofile(out / "units.f32")
    np.savez_compressed(out / "context.npz", in_stock=(1 - out_of_stock / np.maximum(count, 1)[..., None]).astype(np.float32), **daily)
    (out / "meta.json").write_text(json.dumps({"shape": list(units.shape), "days": days, "cities": [int(c) for c, _ in chosen]}))
    print(units.shape, "units an hour", round(units.mean(), 2), "cities", len(per_city), "days", days[0], days[-1])
