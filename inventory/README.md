# Stockroom

Stock and orders for a chain of small warehouses, simple enough for anyone to use. It owns the products, the stock in
each store and the orders. [Jhatpat](https://github.com/Anantam-Singh/JhatPat), the shop, sells from it, and
[SurgeOps](https://github.com/Anantam-Singh/SurgeOps) watches its sales for sudden demand.

## Start it

You need [Node.js](https://nodejs.org) 20 or newer and [MongoDB](https://www.mongodb.com/try/download/community)
running on this computer (or an online database, set as `MONGO_URI` in `server/.env`).

```
npm run setup
npm --prefix server run seed
npm run dev
```

Open http://localhost:3100 and sign in with `manager@stockroom.local` / `stockroom-demo`. Those are the demo owner's
details: change `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `server/.env` before anyone else can reach the server.

Stockroom works on its own. If you also run Jhatpat and SurgeOps, `INTEGRATION_KEY` must be the same in all three
`server/.env` files.

## Who sees what

| | Owner | Worker |
|---|---|---|
| Stores | all of them | only their own |
| Change stock, move orders on, see the history | yes | yes, in their store |
| Add products, change prices | yes | no, because these change every store |
| Add and remove workers | yes | no |

The owner adds workers on the **Workers** page and gives them their login and password. The server checks the store on
every request, so a worker can't reach another store by changing an address. Moving or removing someone counts at once.

## The screens

- **Stock**: every item with **−** and **+**. Tap the number to type an exact count, or the item for a reason, its price
  and what happened to it. **Add many items** takes a whole delivery: fill in a list, paste rows from Excel or a message
  ("Toned milk 20"), or open a CSV file. Names it isn't sure about are marked for you to check.
- **Orders**: what shoppers ordered on Jhatpat, as cards: *New*, *Packing*, *On the way*. One button moves an order on, and
  the shopper sees it. Stock was already taken from this store when the order was placed.
- **History**: every change in stock, why it happened and who did it.

## How it works with the other two

Each order is sent to SurgeOps once, along with the stock levels, without the shopper's name, phone or address. If
SurgeOps is down, orders wait and are sent when it is back. When someone approves a transfer in SurgeOps, it asks
Stockroom to move the stock.

Two shoppers can't buy the same last item: stock is taken in one database step that fails if there isn't enough.

## Publishing

SurgeOps' [publishing guide](https://github.com/Anantam-Singh/SurgeOps/blob/main/docs/PUBLISHING.md) puts all three apps online
together, this one from this repository. The server also delivers the website.

## Commands

| | |
|---|---|
| `npm test` | needs MongoDB for some tests; they use temporary databases |
| `npm --prefix server run seed` | adds the demo stores and products if there are none |
| `npm --prefix server run seed:reset` | deletes **everything** in this database, orders and workers included, and starts again |
