// Read-only snapshot of the MongoDB collections the forecast eval needs, so every variant scores identical data.
const path = require("path");
const S = process.argv[2];
(async () => {
  require("dns").setServers(["8.8.8.8", "8.8.4.4"]);
  require(path.join(S, "node_modules/dotenv")).config({ path: path.join(S, ".env"), quiet: true });
  const mongoose = require(path.join(S, "node_modules/mongoose"));
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  const d = mongoose.connection.db; // find() only
  const [areas, orders, products, festivals] = await Promise.all([
    d.collection("areas").find({}).toArray(),
    d.collection("orders").find({}, { projection: { areaId: 1, items: 1, placedAt: 1, metadata: 1 } }).toArray(),
    d.collection("products").find({}, { projection: { category: 1 } }).toArray(),
    d.collection("festivals").find({}).toArray(),
  ]);
  await mongoose.disconnect();
  require("fs").writeFileSync(path.join(__dirname, "dbsnap.json"), JSON.stringify({ takenAt: Date.now(), areas, orders, products, festivals }));
  console.log("areas", areas.length, "orders", orders.length, "festivals", festivals.length);
})().catch((e) => { console.error(e.message); process.exit(1); });
