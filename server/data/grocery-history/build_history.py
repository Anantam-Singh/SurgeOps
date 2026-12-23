"""Builds orders.csv.gz from the Complete Journey grocery dataset.

You only need this to change the product mapping: orders.csv.gz is already in
the repo. See README.md for the source, its licence and what is changed.

    pip install pyreadr pandas
    python build_history.py path/to/products.rda path/to/transactions.rds

Add a Monday and an output file to build the same thing from another season,
which is how the forecasting models were compared (eval/research/r7).
"""
import csv
import gzip
import io
import json
import sys
from pathlib import Path

import pandas as pd
import pyreadr

HERE = Path(__file__).parent
FIRST_MONDAY = "2017-08-28"
HISTORY_WEEKS = 3  # weeks of history produced
POOLED_WEEKS = 4   # real weeks added together to make each one
STORE_SIZE = {"KRM": 1.6, "IND": 1.3, "HSR": 1.0, "JAY": 0.9, "WHF": 1.1, "ELC": 0.6}
MAX_QTY = 12       # larger quantities are weights and bulk codes, not packs


def load(path):
    return next(iter(pyreadr.read_r(path).values()))


def main(products_file, transactions_file, first_monday=FIRST_MONDAY, out_file=HERE / "orders.csv.gz"):
    mapping = json.loads((HERE / "products.json").read_text(encoding="utf-8"))
    sku_of = {name: p["sku"] for p in mapping for name in p["source"]}

    products = load(products_file)[["product_id", "product_type"]]
    missing = set(sku_of) - set(products.product_type.dropna())
    if missing:
        sys.exit(f"Not in the dataset: {sorted(missing)}")
    products = products.assign(sku=products.product_type.map(sku_of)).dropna(subset=["sku"])

    lines = load(transactions_file).merge(products[["product_id", "sku"]], on="product_id")
    lines = lines[lines.quantity.between(1, MAX_QTY)]
    # Stored as UTC; the shops are in US Eastern time.
    when = lines.transaction_timestamp.dt.tz_localize("UTC").dt.tz_convert("America/New_York").dt.tz_localize(None)
    day = (when.dt.normalize() - pd.Timestamp(first_monday)).dt.days
    lines = lines.assign(day=day, minute=when.dt.hour * 60 + when.dt.minute)
    lines = lines[lines.day.between(0, HISTORY_WEEKS * POOLED_WEEKS * 7 - 1)]

    # Real shops are too small on their own, so they are grouped into six.
    group, filled = {}, dict.fromkeys(STORE_SIZE, 0)
    for store, size in lines.groupby("store_id").size().sort_values(ascending=False, kind="stable").items():
        target = min(STORE_SIZE, key=lambda code: filled[code] / STORE_SIZE[code])
        group[store] = target
        filled[target] += size
    lines["store"] = lines.store_id.map(group)

    # Source week 0, 3, 6, 9 -> history week 0; 1, 4, 7, 10 -> week 1; ...
    # The weekday and the time of day never change.
    lines["day"] = (lines.day // 7 % HISTORY_WEEKS) * 7 + lines.day % 7
    lines["qty"] = lines.quantity.astype(int)

    items = lines.groupby(["day", "minute", "store", "basket_id", "sku"]).qty.sum().reset_index()
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(["day", "minute", "store", "items"])
    count = 0
    for (d, minute, store, _), basket in items.groupby(["day", "minute", "store", "basket_id"]):
        writer.writerow([d, minute, store, " ".join(f"{s}:{q}" for s, q in zip(basket.sku, basket.qty))])
        count += 1
    # mtime=0 so the same input always gives the same file.
    Path(out_file).write_bytes(gzip.compress(out.getvalue().encode(), 9, mtime=0))

    items["category"] = items.sku.map({p["sku"]: p["category"] for p in mapping})
    print(f"{count:,} orders, {items.qty.sum():,} units, from {len(group)} shops")
    print((items.pivot_table(index="store", columns="category", values="qty", aggfunc="sum") / (HISTORY_WEEKS * 7)).round(0))
    print((items.groupby(items.minute // 60).qty.sum() / items.qty.sum() * 100).round(1).to_dict())


if __name__ == "__main__":
    if len(sys.argv) not in (3, 5):
        sys.exit(__doc__)
    main(*sys.argv[1:])
