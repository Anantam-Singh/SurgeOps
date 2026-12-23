"""Round 8, step 1: a whole year of real baskets with its real dates and prices.

    python r8/year.py <products.rda> <transactions.rds> <out folder>

Same products as data/grocery-history, but weeks are not added together, so
holidays stay where they were. The shops are grouped into three (A, B, C) to
keep enough sales in each hour. Writes orders.csv.gz and prices.csv.
"""
import gzip
import io
import json
import sys
from pathlib import Path

import pandas as pd
import pyreadr

GROUPS = 3
load = lambda path: next(iter(pyreadr.read_r(path).values()))

if __name__ == "__main__":
    products_file, transactions_file, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    mapping = json.loads((Path(__file__).parents[3] / "data/grocery-history/products.json").read_text("utf-8"))
    sku_of = {name: p["sku"] for p in mapping for name in p["source"]}
    category = {p["sku"]: p["category"] for p in mapping}
    products = load(products_file)[["product_id", "product_type"]]
    products = products.assign(sku=products.product_type.map(sku_of)).dropna(subset=["sku"])
    lines = load(transactions_file).merge(products[["product_id", "sku"]], on="product_id")
    lines = lines[lines.quantity.between(1, 12)]
    when = lines.transaction_timestamp.dt.tz_localize("UTC").dt.tz_convert("America/New_York").dt.tz_localize(None)
    lines = lines.assign(day=(when.dt.normalize() - pd.Timestamp("2017-01-02")).dt.days, minute=when.dt.hour * 60 + when.dt.minute, qty=lines.quantity.astype(int))
    lines = lines[lines.day.between(0, 363)]

    filled, group = dict.fromkeys("ABC"[:GROUPS], 0), {}
    for store, size in lines.groupby("store_id").size().sort_values(ascending=False, kind="stable").items():
        target = min(filled, key=filled.get)
        group[store] = target
        filled[target] += size
    lines["store"] = lines.store_id.map(group)
    lines["category"] = lines.sku.map(category)

    lines["discount"] = lines.retail_disc + lines.coupon_match_disc
    lines["list"] = lines.sales_value + lines.discount
    prices = lines.assign(hour=lines.day * 24 + lines.minute // 60).groupby(["store", "category", "hour"])[["list", "discount", "coupon_disc"]].sum()
    prices.round(3).to_csv(out / "prices.csv")

    items = lines.groupby(["day", "minute", "store", "basket_id", "sku"]).qty.sum().reset_index()
    items["text"] = items.sku + ":" + items.qty.astype(str)
    rows = items.groupby(["day", "minute", "store", "basket_id"]).text.agg(" ".join).reset_index()
    buf = io.StringIO()
    rows[["day", "minute", "store", "text"]].rename(columns={"text": "items"}).to_csv(buf, index=False, lineterminator="\n")
    (out / "orders.csv.gz").write_bytes(gzip.compress(buf.getvalue().encode(), 6, mtime=0))
    print(len(rows), "orders,", items.qty.sum(), "units; share of sales discounted", round(lines.discount.sum() / lines.list.sum(), 3))
