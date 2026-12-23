# Sales history from real baskets

`npm run demo:data` loads this as the stores' order history: 22,836 orders (110,107 units) from 223 real supermarkets.

**Source:** [Complete Journey](https://github.com/bradleyboehmke/completejourney), an R package of grocery purchases by 2,469 US households during 2017. It originates from 84.51°'s Complete Journey 2.0 files. The package's DESCRIPTION gives its licence as CC0. 84.51°'s own terms were not checked, so check them before using this data commercially.

**Real:** which items were bought together, how many, the time of day and the day of the week.

**Changed to fit the demo:**

- US product types are mapped to the shop's products. For example, "RAMEN NOODLES/RAMEN CUPS" became instant noodles. `products.json` has the whole mapping. Some are only the nearest match, such as pretzels for namkeen.
- The real shops are small, so they are grouped into six stores, and four weeks (28 August to 19 November 2017) are added together to make each history week.
- Dates are moved so the history ends today. Weekdays and local times are kept.
- Prices are the shop's own rupee prices, not the dataset's.

So this shows how people really shop, but not how people in Bengaluru shop.

`build_history.py` rebuilds `orders.csv.gz` from the original files.
