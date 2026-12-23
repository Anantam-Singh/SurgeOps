require("dotenv").config({ quiet: true });

const config = {
  PORT: Number(process.env.PORT) || 5100,
  MONGO_URI: process.env.MONGO_URI,
  MONGO_DB: process.env.MONGO_DB || undefined, // used when the connection string names no database
  START_WITH_DEMO: process.env.START_WITH_DEMO === "on", // once: six stores and 45 products
  JWT_SECRET: process.env.JWT_SECRET,
  INTEGRATION_KEY: process.env.INTEGRATION_KEY,
  ADMIN_EMAIL: process.env.ADMIN_EMAIL,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  // Render tells an app its own address.
  CLIENT_URL: process.env.CLIENT_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3100",
  SURGEOPS_API_URL: process.env.SURGEOPS_API_URL || "http://localhost:5000",
};

function validate(names) {
  const missing = names.filter((name) => !config[name]);
  if (missing.length === 0) {
    if (process.env.NODE_ENV !== "production" || config.ADMIN_PASSWORD !== "stockroom-demo") return;
    console.error("Choose your own ADMIN_PASSWORD before publishing: the demo one is in the README.");
    process.exit(1);
  }
  console.error(`Missing in Stockroom's server/.env: ${missing.join(", ")}. Run "npm run setup".`);
  process.exit(1);
}

module.exports = { ...config, validate };
