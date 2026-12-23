# Publishing the three apps

Each app becomes one service at one address: its server also delivers its website. The files `render.yaml` in
SurgeOps, [Stock_Room](https://github.com/Anantam-Singh/Stock_Room) and
[JhatPat](https://github.com/Anantam-Singh/JhatPat) set this up on [Render](https://render.com). Any host that can keep a
Node.js server running works too. Vercel is not a good fit: the servers do work between requests.

## Before you start

- **Render's free plan is for trying things out.** A free service sleeps after 15 minutes without visitors and takes about
  a minute to wake. While SurgeOps sleeps it finds no surges. All free services share 750 hours a month
  ([limits](https://render.com/docs/free)).
- **The free map services are not for a real shop.** Read the
  [address lookup policy](https://operations.osmfoundation.org/policies/nominatim/) and the
  [map picture policy](https://operations.osmfoundation.org/policies/tiles/), and use a paid provider for commercial use.
- Orders hold names, phone numbers and addresses. Tell shoppers what you keep before taking real orders.

## 1. The database

1. In [MongoDB Atlas](https://www.mongodb.com/products/platform/atlas-database), create a free cluster in Mumbai or Singapore.
2. Create a database user with a long random password.
3. Under network access, allow the addresses your host uses. Render lists them on each service's Connect menu.
4. Copy the connection string. Stockroom uses it with `/surgeops_inventory` before the `?`, SurgeOps with `/surgeops_network`.

## 2. The apps

Make one long random text for `INTEGRATION_KEY` and use it in all three:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

In Render choose **New**, **Blueprint**, pick the repo and fill in what it asks for. Start with Stockroom, then SurgeOps,
then Jhatpat. An app's address is usually `https://<name>.onrender.com`. If Render gives another one, correct it in the
other apps' environment settings.

A published Jhatpat takes only cash until you fill in `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. Practice payments work
on your own computer only.

Stockroom won't start with the demo password. Choose your own.

## 3. SurgeOps' account and history

On your computer, in the SurgeOps folder, with the Atlas string for `surgeops_network`:

```
$env:MONGO_URI = "mongodb+srv://..."
npm --prefix server run demo:data
npm --prefix server run set-password -- --email=demo@surgeops.local --password="your own password"
Remove-Item Env:MONGO_URI
```

`demo:data` loads three weeks of supermarket sales and some made-up surges. For a real start, sign up in SurgeOps instead
and set `INTEGRATION_ACCOUNT_EMAIL` to that account.

## 4. Check it

Open Jhatpat, order one item with cash, and see it appear in Stockroom under **Orders**, then in SurgeOps.
