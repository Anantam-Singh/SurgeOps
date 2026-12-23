/**
 * order.model.js
 * See doc §2.5 — Orders Collection (raw event stream for velocity calc)
 */

const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true },
    qty: { type: Number, required: true, min: 1 },
    category: { type: String, required: true }, // denormalized to avoid join in velocity calc
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    areaId: { type: String, required: true, index: true }, // ref -> Areas
    externalId: { type: String }, // the Inventory app's order id, if it came from there
    items: { type: [orderItemSchema], required: true },
    totalAmount: { type: Number, min: 0 },
    status: {
      type: String,
      enum: ["confirmed", "cancelled", "pending"],
      default: "confirmed",
    },
    eventTags: { type: [String], default: [] },
    placedAt: { type: Date, required: true, default: Date.now, index: true },
    schemaVersion: { type: Number, default: 1 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    strict: false,
    timestamps: { createdAt: true, updatedAt: false }, // doc only shows createdAt for orders
  }
);

// Compound index: most velocity queries filter by areaId + time window together
orderSchema.index({ areaId: 1, placedAt: -1 });
// The same external order can be delivered twice but must only be counted once.
orderSchema.index({ externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: "string" } } });

module.exports = mongoose.model("Order", orderSchema);