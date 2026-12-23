# Publishing the three apps

[`render.yaml`](../render.yaml) puts all three apps on [Render](https://render.com) in one go, each from its own
repository. Each app is one service at one address: its server also delivers its website. The data goes into a free
MongoDB Atlas database.

| App | Address |
|---|---|
| Jhatpat, the shop | https://jhatpat.onrender.com |
| Stockroom | https://jhatpat-stockroom.onrender.com |
| SurgeOps | https://jhatpat-surgeops.onrender.com |

## Before you start

- **Render's free plan is for trying things out.** A free service sleeps after 15 minutes without visitors and takes about
  a minute to wake. While SurgeOps sleeps it finds no surges. All free services share 750 hours a month
  ([limits](https://render.com/docs/free)).
- **The free map services are not for a real shop.** Read the
  [address lookup policy](https://operations.osmfoundation.org/policies/nominatim/) and the
  [map picture policy](https://operations.osmfoundation.org/policies/tiles/), and use a paid provider for commercial use.
- Orders hold names, phone numbers and addresses. Tell shoppers what you keep before taking real orders.

## 1. The database

1. In [MongoDB Atlas](https://cloud.mongodb.com), create a free cluster in Singapore, where the apps run too.
2. Create a database user with a long random password.
3. Copy the connection string for Node.js and put that password in it. Both apps that store data use the same string, each
   with its own database.

## 2. The apps

In Render choose **New**, **Blueprint**, and pick the SurgeOps repository. It asks for:

| App | Setting | What to fill in |
|---|---|---|
| Stockroom | `MONGO_URI` | the connection string |
| | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | the sign-in you want for Stockroom |
| SurgeOps | `MONGO_URI` | the same connection string |
| | `INTEGRATION_ACCOUNT_EMAIL`, `ACCOUNT_PASSWORD` | the sign-in you want for SurgeOps |

The demo passwords are refused. Everything else is filled in: the apps' shared key, their addresses and settings.

## 3. Let the apps reach the database

Atlas refuses every address you haven't allowed. In Render, open a service, choose **Connect** and then **Outbound**, and
add those address ranges in Atlas under **Network Access**. Then choose **Manual Deploy** on Stockroom and SurgeOps.

At their first start the apps add six stores, 45 products and three weeks of supermarket sales by themselves. For a
network of your own, set `START_WITH_DEMO` to `off` on both before that.

## 4. Check it

Open Jhatpat, order one item with cash, and see it appear in Stockroom under **Orders**, then in SurgeOps.

## Later

- **Passwords:** change `ADMIN_PASSWORD` or `ACCOUNT_PASSWORD` in Render's environment settings.
- **Online payment:** a published Jhatpat takes only cash until you add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to its
  environment settings. Practice payments work on your own computer only.
- **Address search:** `GEOCODER_URL` set to `off` turns it off in Jhatpat.
- **Updates:** Render publishes every push to `main`.
- **Another host:** any host that keeps a Node.js server running works, with the same settings. Vercel is not a good fit:
  the servers do work between requests.
