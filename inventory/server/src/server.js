const mongoose = require("mongoose");
const config = require("./config");
config.validate(["MONGO_URI", "JWT_SECRET", "INTEGRATION_KEY", "ADMIN_EMAIL", "ADMIN_PASSWORD"]);

const app = require("./app");
const surgeops = require("./surgeopsSync");
const models = require("./models");
const { seedOnce } = require("./seed");

async function start() {
  await mongoose.connect(config.MONGO_URI, { dbName: config.MONGO_DB, serverSelectionTimeoutMS: 10000 });
  // Orders rely on these unique indexes to never be placed twice.
  await Promise.all(Object.values(models).map((m) => m.init()));
  if (config.START_WITH_DEMO && (await seedOnce())) console.log("Added the demo stores and products.");
  const server = app.listen(config.PORT, (err) => {
    if (err) {
      console.error(`Inventory server couldn't start: ${err.message}`);
      process.exit(1);
    }
    console.log(`Inventory server on http://localhost:${config.PORT}`);
  });
  surgeops.start();

  const stop = () => server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

start().catch((err) => {
  console.error(`Inventory server couldn't start: ${err.message}`);
  process.exit(1);
});
