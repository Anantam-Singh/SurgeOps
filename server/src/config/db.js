const dns = require("dns");
// Force DNS through Google's resolvers so Atlas SRV (mongodb+srv://) lookups
// succeed on networks whose default resolver mishandles SRV/TXT records.
dns.setServers(["8.8.8.8", "8.8.4.4"]);

const mongoose = require("mongoose");
const { MONGO_URI, MONGO_DB } = require("./env");

const connectDB = async () => {
  // Surface connection-lifecycle events instead of failing silently: a dropped
  // Atlas connection mid-run otherwise just manifests as hanging requests.
  mongoose.connection.on("error", (err) => {
    console.error("MongoDB connection error:", err.message);
  });
  mongoose.connection.on("disconnected", () => {
    console.warn("MongoDB disconnected");
  });
  mongoose.connection.on("reconnected", () => {
    console.log("MongoDB reconnected");
  });

  try {
    await mongoose.connect(MONGO_URI, {
      dbName: MONGO_DB,
      // Fail fast with a clear error rather than hanging ~30s on an unreachable
      // cluster or a bad connection string.
      serverSelectionTimeoutMS: 10000,
    });

    console.log("MongoDB Connected");
  } catch (error) {
    console.error("MongoDB Connection Failed");
    console.error(error.message);
    process.exit(1);
  }
};

module.exports = connectDB;
