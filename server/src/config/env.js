require("dotenv").config();

// Centralized, typed access to every environment variable the server reads.
// Loaded first (see server.js) so any module that reads process.env at
// require-time (auth/passport, ai/aiService) sees a populated environment.

function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// Render tells an app its own address, so nobody has to type it in.
const ownAddress = process.env.RENDER_EXTERNAL_URL;

const env = {
  NODE_ENV: process.env.NODE_ENV || "development",
  PORT: num(process.env.PORT, 5000),
  MONGO_URI: process.env.MONGO_URI,
  // The database to use when the connection string doesn't name one.
  MONGO_DB: process.env.MONGO_DB || undefined,
  JWT_SECRET: process.env.JWT_SECRET,
  DEFAULT_SURGE_PCT: num(process.env.DEFAULT_SURGE_PCT, 50),
  AI_PROVIDER: process.env.AI_PROVIDER,
  AI_MODEL: process.env.AI_MODEL,
  GEMINI_KEY: process.env.GEMINI_KEY,
  OPENAI_KEY: process.env.OPENAI_KEY,
  OCCASION_EFFECTS: process.env.OCCASION_EFFECTS !== "off",
  OPENWEATHER_API_KEY: process.env.OPENWEATHER_API_KEY,
  RECALIBRATION_CRON: process.env.RECALIBRATION_CRON,
  CLIENT_URL: process.env.CLIENT_URL || ownAddress,
  SERVER_BASE_URL: process.env.SERVER_BASE_URL || ownAddress,
  // Connection to the Inventory and shop apps (see modules/integrations).
  INTEGRATION_KEY: process.env.INTEGRATION_KEY,
  INTEGRATION_ACCOUNT_EMAIL: (process.env.INTEGRATION_ACCOUNT_EMAIL || "demo@surgeops.local").trim().toLowerCase(),
  // For a published SurgeOps (see firstStart.js).
  ACCOUNT_PASSWORD: process.env.ACCOUNT_PASSWORD,
  START_WITH_DEMO: process.env.START_WITH_DEMO === "on",
  SIGN_UP: process.env.SIGN_UP !== "off",
  INVENTORY_API_URL: process.env.INVENTORY_API_URL || "http://localhost:5100",
};

/**
 * Validate configuration at startup and fail fast with an actionable message
 * rather than crashing cryptically on the first DB query or login. Called from
 * server.js — the seed/backfill scripts, which only need MONGO_URI, get the
 * same MONGO_URI check for free without requiring a JWT secret.
 */
function validateEnv({ requireAuthSecret = true } = {}) {
  const missing = [];
  if (!env.MONGO_URI) missing.push("MONGO_URI (MongoDB connection string)");
  if (requireAuthSecret && !env.JWT_SECRET) {
    missing.push('JWT_SECRET (run: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))")');
  }

  if (missing.length > 0) {
    console.error("Missing required environment variables:");
    for (const item of missing) console.error(`  - ${item}`);
    console.error("Set them in server/.env (see server/.env.example) and restart.");
    process.exit(1);
  }
}

module.exports = { ...env, validateEnv };
