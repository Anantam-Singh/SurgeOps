const express = require("express");
const cors = require("cors");
const { CLIENT_URL } = require("./config/env");
const passport = require("./modules/auth/passport");
const errorHandler = require("./middleware/errorHandler");
const requestLogger = require("./middleware/requestLogger");

const app = express();

// Lock CORS to the configured frontend origin in production; fall back to
// reflecting any origin when CLIENT_URL isn't set (local dev convenience).
app.use(cors(CLIENT_URL ? { origin: CLIENT_URL } : {}));
// Bound the request body so a malformed/oversized payload can't exhaust memory.
app.use(express.json({ limit: "1mb" }));
app.use(requestLogger);
app.use(passport.initialize());

require("./middleware/website")(app);

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Surge Demand Detection Backend Running",
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Surge Demand Detection Backend Running",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/products", require("./modules/products/product.route"));
app.use("/api/areas", require("./modules/areas/area.route"));
app.use("/api/orders", require("./modules/orders/order.route"));
app.use("/api/surges", require("./modules/surges/surge.route"));
app.use("/api/recommendations", require("./modules/recommendations/recommendation.route"));
app.use("/api/enrichment", require("./modules/enrichment/enrichment.route"));
app.use("/api/analytics", require("./modules/analytics/analytics.route"));
app.use("/api/ml", require("./modules/ml/ml.route"));
app.use("/api/auth", require("./modules/auth/auth.route"));
app.use("/api/integrations/inventory", require("./modules/integrations/inventory.route"));

app.use((req, res) => {
  res.status(404).json({
    success: false,
    data: null,
    error: { code: "NOT_FOUND", message: "Route not found" },
  });
});

app.use(errorHandler);

module.exports = app;