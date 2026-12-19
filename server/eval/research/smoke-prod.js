// Read-only smoke test of the production path: trainFromDatabase (worker thread) + a live forecast.
const path = require("path");
const S = process.argv[2];
(async () => {
  require("dns").setServers(["8.8.8.8", "8.8.4.4"]);
  require(path.join(S, "node_modules/dotenv")).config({ path: path.join(S, ".env"), quiet: true });
  const mongoose = require(path.join(S, "node_modules/mongoose"));
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  const model = require(path.join(S, "src/engine/ml/demandForecastModel"));
  const { describeFeature } = require(path.join(S, "src/engine/ml/features"));
  const Area = mongoose.connection.db.collection("areas");
  const t0 = Date.now();
  const status = await model.trainFromDatabase();
  console.log("trained:", status.trained, "rows:", status.sampleCount, "version:", status.modelVersion, "in", ((Date.now() - t0) / 1000).toFixed(1), "s");
  console.log("top drivers:", status.topFeatures.map((f) => `${describeFeature(f.name)} ${(f.importance * 100).toFixed(0)}%`).join("; "));
  const area = await Area.findOne({ name: "Koramangala Hub" });
  const orders = await mongoose.connection.db.collection("orders").find({ areaId: area._id, placedAt: { $gte: new Date(Date.now() - 6 * 864e5) } }).toArray();
  for (const o of orders) o.placedAt = new Date(o.placedAt);
  for (const category of ["beverages", "snacks", "essentials"]) {
    const p = await model.predictForAreaCategory({ area, category, orders });
    console.log(`Koramangala ${category}: forecast ${p.predictedDemand} units next hour, confidence ${(p.confidence * 100).toFixed(0)}%`);
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
