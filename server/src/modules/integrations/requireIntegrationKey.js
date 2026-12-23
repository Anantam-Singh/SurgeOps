const crypto = require("crypto");
const { INTEGRATION_KEY } = require("../../config/env");
const AppError = require("../../middleware/AppError");

const digest = (value) => crypto.createHash("sha256").update(String(value ?? "")).digest();

/** Server-to-server auth for the Inventory and shop apps (shared secret). */
function requireIntegrationKey(req, res, next) {
  if (!INTEGRATION_KEY) {
    return next(new AppError("INTEGRATION_DISABLED", "INTEGRATION_KEY is not set in server/.env", 503));
  }
  if (!crypto.timingSafeEqual(digest(req.headers["x-integration-key"]), digest(INTEGRATION_KEY))) {
    return next(new AppError("UNAUTHORIZED", "Missing or wrong integration key", 401));
  }
  next();
}

module.exports = requireIntegrationKey;
