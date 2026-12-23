# Jhatpat

A quick-delivery grocery shop in the style of Blinkit. It sells what the nearest warehouse has on its shelves. It has no
database: products, stock and orders belong to [Stockroom](https://github.com/Anantam-Singh/Stock_Room), which must be
running. [SurgeOps](https://github.com/Anantam-Singh/SurgeOps) is optional and tells the shop what is selling unusually fast.

## Start it

You need [Node.js](https://nodejs.org) 20 or newer, and Stockroom running.

1. `npm run setup`
2. Copy the `INTEGRATION_KEY` line from Stockroom's `server/.env` into this app's `server/.env`.
3. `npm run dev`
4. Open http://localhost:3200

## What shoppers can do

- **Set the address on a map**, by searching for a place, or with "Use my location".
- **Search** by typing or speaking, with a category filter. It understands typos and everyday names ("doodh", "aloo"), and
  shows the closest matches first, then related items. For a dish the shop doesn't sell ("pizza"), it shows what goes into it.
- **Sort** by price or name, and hide what is sold out. "Tell me" on a sold-out product shows a note on the site once it is
  back. Nothing is sent by phone or email.
- Save products, use coupons, tip the rider, leave delivery instructions, pay online or in cash.
- Follow an order on its own page with a map, cancel it until packing starts, and order again.
- Rate a delivered order, which the store reads in Stockroom, and print the bill. The bill is a receipt, not a GST invoice.
- Keep their details and addresses on a profile page.

Addresses, saved products and the cart are kept in the browser. There are no shopper accounts: an order belongs to the
browser that placed it.

## Which warehouse delivers

The nearest one within **5 km in a straight line**. An order takes stock from that warehouse only. Farther away, the shop
says "Service not available". The server checks this again when the order is placed. Change it with `DELIVERY_RADIUS_KM`.

The delivery time is an **estimate**: 5 minutes of packing, then the ride at 20 km/h, taking roads as 1.4 times the straight
line. It knows nothing about traffic or how busy the store is. Set `PACKING_MINUTES` and `RIDER_KMH` to what your store and
riders really manage.

## Maps and address lookup: read this before you publish

By default they use OpenStreetMap's free public servers, which are fine for trying things out but **not meant for heavy or
commercial use**. Please read their rules:

- [Address lookup policy](https://operations.osmfoundation.org/policies/nominatim/): at most 1 request a second for the whole app, no
  search-as-you-type, results kept, credit shown. The server already keeps to these.
- [Map picture policy](https://operations.osmfoundation.org/policies/tiles/): credit shown, no bulk downloading, access can be withdrawn.

For a real shop, use a paid provider or your own server: set `GEOCODER_URL` and `MAP_TILE_URL` in `server/.env`.
`GEOCODER_URL=off` turns address lookup off.

Voice search uses the browser's own speech recognition. It works in Chrome, Edge and Safari, not in Firefox. Chrome sends
the recording to Google to turn it into text.

## What a surge changes

| Severity | Most per order | Price |
|---|---|---|
| none | 10 | normal |
| warning | 6 | normal |
| high | 4 | +5% |
| critical | 3 | +10% |

Essentials never get dearer. Set `SURGE_PRICING=off` in `server/.env` to only limit quantities. The rules are in
`server/src/surgeRules.js`. If SurgeOps is down the shop sells at normal prices.

## Taking online payments

Shoppers choose UPI, card, netbanking, wallet or cash on delivery.

Cash works straight away. On your own computer the others work too, as **practice payments**: a stand-in window that
takes no money and asks for no card or bank details. The rest is real, so you can try paying, declining, cancelling and
refunds. A published shop never has it: without Razorpay keys, that one only takes cash.

For real UPI, card, netbanking and wallet payments:

1. Create an account at [razorpay.com](https://razorpay.com).
2. In the Dashboard choose **Test Mode**, then **Account & Settings**, **API keys**, **Generate key**.
3. Put both values in `server/.env` and restart the server:
   ```
   RAZORPAY_KEY_ID=rzp_test_...
   RAZORPAY_KEY_SECRET=...
   ```
4. Buy something with one of Razorpay's [test cards](https://razorpay.com/docs/payments/payments/test-card-details/). No money moves.

To take real money, finish Razorpay's activation and use the live keys instead.

The items are held for 15 minutes while someone pays. The server checks Razorpay's signature, and only then takes the
payment and places the order. If the shopper closes the window, the items go back on the shelf. If the page closes
after paying, the server finds the payment within a minute. Cancelling a paid order refunds it.

## Publishing

SurgeOps' [publishing guide](https://github.com/Anantam-Singh/SurgeOps/blob/main/docs/PUBLISHING.md) puts all three apps online
together, this one from this repository. The server also delivers the website.

## Tests

`npm test`. They use stand-ins for Razorpay and Stockroom.
