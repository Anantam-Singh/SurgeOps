const mongoose = require("mongoose");

const categoryImpactSchema = new mongoose.Schema(
  {
    category: { type: String, required: true },
    multiplier: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const festivalSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    city: { type: String, required: true, index: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    categoryImpacts: { type: [categoryImpactSchema], default: [] },
    schemaVersion: { type: Number, default: 1 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { strict: false, timestamps: true }
);

festivalSchema.index({ city: 1, startDate: 1, endDate: 1 });

module.exports = mongoose.model("Festival", festivalSchema);