/**
 * recommendation.model.js
 * See doc §2.7 — Recommendations Collection
 */

const mongoose = require("mongoose");

const optionSchema = new mongoose.Schema({ areaId: String, units: Number, distanceKm: Number, salesSaved: Number }, { _id: false });

const reasonSchema = new mongoose.Schema(
  {
    sourceSurplusUnits: { type: Number },
    targetDeficitUnits: { type: Number },
    distanceKm: { type: Number },
    perishableRisk: { type: String, enum: ["low", "medium", "high"] },
    // From engine/recommender/transferPlanner.js. "Sales" are units expected over the next `planHours`.
    planHours: { type: Number },
    targetStock: { type: Number },
    targetSales: { type: Number },
    hoursLeft: { type: Number }, // until the shelf is empty; null if it should last
    chanceShort: { type: Number },
    sourceStock: { type: Number },
    sourceSales: { type: Number },
    salesSaved: { type: Number }, // at the receiving store, less what the sender loses
    salesLost: { type: Number }, // that the sender may lose itself; already taken off salesSaved
    wasteAvoided: { type: Number },
    otherOptions: { type: [optionSchema], default: undefined },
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
    alertId: { type: String, default: null, index: true }, // ref -> SurgeAlerts; null if the store runs short without a surge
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
      // expired: no longer needed before anyone decided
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