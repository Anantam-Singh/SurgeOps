/**
 * product.model.js
 * See doc §2.3 — Products Collection
 */

const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, required: true, index: true },
    subCategory: { type: String },
    unitPrice: { type: Number, min: 0 },
    perishable: { type: Boolean, default: false },
    tags: { type: [String], default: [] },
    schemaVersion: { type: Number, default: 1 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    strict: false,
    timestamps: true, // adds createdAt / updatedAt automatically
  }
);



module.exports = mongoose.model("Product", productSchema);