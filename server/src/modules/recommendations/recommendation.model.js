/**
 * recommendation.model.js
 * See doc §2.7 — Recommendations Collection
 */

const mongoose = require("mongoose");

const reasonSchema = new mongoose.Schema(
  {
    sourceSurplusUnits: { type: Number },
    targetDeficitUnits: { type: Number },
    distanceKm: { type: Number },
    perishableRisk: { type: String, enum: ["low", "medium", "high"] },
  },
  { _id: false }
);

const featureImportanceSchema = new mongoose.Schema(
  {
    name: { type: String },
    importance: { type: Number },
  },
  { _id: false }
);

// Output of engine/ml/demandForecastModel.js (two boosters, averaged) — the
// forecast that made transferQty forward-looking instead of a snapshot heuristic.
const mlPredictionSchema = new mongoose.Schema(
  {
    predictedDemand: { type: Number, default: null },
    confidence: { type: Number, min: 0, max: 1, default: null },
    topFeatures: { type: [featureImportanceSchema], default: [] },
    modelVersion: { type: String, default: null },
    trained: { type: Boolean, default: false },
  },
  { _id: false }
);

const recommendationSchema = new mongoose.Schema(
  {
    alertId: { type: String, required: true, index: true }, // ref -> SurgeAlerts
    targetAreaId: { type: String, required: true },
    sourceAreaId: { type: String, default: null }, // null if no source area found (§7 procurement hook)
    sku: { type: String, required: true },
    transferQty: { type: Number, required: true, min: 0 },
    reason: { type: reasonSchema, default: () => ({}) }, // structured, machine-verifiable basis
    mlPrediction: { type: mlPredictionSchema, default: () => ({}) },
    aiRationale: { type: String, default: null },
    aiProvider: { type: String, default: null }, // "gemini" | "openai" | "offline"
    confidence: { type: Number, min: 0, max: 1, default: null },
    status: {
      type: String,
      // expired: the surge ended before anyone decided
      enum: ["suggested", "accepted", "rejected", "executed", "expired"],
      default: "suggested",
    },
    schemaVersion: { type: Number, default: 1 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    strict: false,
    timestamps: { createdAt: true, updatedAt: false },
  }
);

module.exports = mongoose.model("Recommendation", recommendationSchema);