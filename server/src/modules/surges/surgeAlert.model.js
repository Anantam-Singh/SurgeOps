/**
 * surgeAlert.model.js
 * See doc §2.6 — SurgeAlerts Collection
 */

const mongoose = require("mongoose");

const surgeAlertSchema = new mongoose.Schema(
  {
    areaId: { type: String, required: true, index: true },
    category: { type: String, required: true },
    sku: { type: String }, // optional: alert can be category-level or sku-level
    baselineDemand: { type: Number, required: true },
    currentDemand: { type: Number, required: true },
    surgePercentage: { type: Number, required: true },
    thresholdUsed: { type: Number, required: true }, // stored for audit (§3.2)
    windowMinutes: { type: Number, required: true },
    severity: {
      type: String,
      enum: ["warning", "high", "critical"],
      required: true,
    },
    status: {
      type: String,
      enum: ["open", "acknowledged", "resolved"],
      default: "open",
    },
    detectorStrategy: { type: String, default: "rule_based_v1" }, // surge_gbm_v1 (trained) or rule_based_v2
    schemaVersion: { type: Number, default: 1 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    detectedAt: { type: Date, default: Date.now },
    resolvedAt: { type: Date, default: null },
  },
  {
    strict: false,
    timestamps: { createdAt: true, updatedAt: false },
  }
);

surgeAlertSchema.index({ areaId: 1, category: 1, status: 1 });

module.exports = mongoose.model("SurgeAlert", surgeAlertSchema);