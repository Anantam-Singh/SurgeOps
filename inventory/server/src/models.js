const mongoose = require("mongoose");
const { Schema } = mongoose;

const storeSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    city: { type: String, required: true },
    coordinates: { type: [Number], required: true }, // [lng, lat]
    reorderBufferPct: { type: Number, default: 15 }, // below this share of capacity = needs restocking
    surgeSensitivity: { type: String, enum: ["low", "medium", "high"], default: "medium" },
  },
  { timestamps: true }
);

const productSchema = new Schema(
  {
    sku: { type: String, required: true, unique: true, uppercase: true, trim: true, match: /^[A-Z0-9-]{3,24}$/ },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    size: { type: String, trim: true, default: "" },
    // Demand is measured per category, and the key becomes a field name in
    // SurgeOps, so it is limited to simple characters.
    category: { type: String, required: true, lowercase: true, trim: true, match: /^[a-z0-9_-]{2,30}$/ },
    subCategory: { type: String, trim: true, default: "" },
    unitPrice: { type: Number, required: true, min: 1 },
    perishable: { type: Boolean, default: false },
    pack: {
      shape: { type: String, default: "box" },
      color: { type: String, default: "#8FA6A8", match: /^#[0-9A-Fa-f]{6}$/ },
      accent: { type: String, default: "#FFFFFF", match: /^#[0-9A-Fa-f]{6}$/ },
    },
  },
  { timestamps: true }
);

const stockSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    sku: { type: String, required: true },
    onHand: { type: Number, required: true, min: 0, default: 0 },
    capacity: { type: Number, required: true, min: 0, default: 0 },
  },
  { timestamps: true }
);
stockSchema.index({ storeId: 1, sku: 1 }, { unique: true });

/** Append-only record of every change in stock. */
const movementSchema = new Schema({
  storeId: { type: Schema.Types.ObjectId, required: true },
  sku: { type: String, required: true },
  delta: { type: Number, required: true },
  balance: { type: Number, required: true },
  type: { type: String, enum: ["opening", "sale", "sale_cancelled", "received", "written_off", "counted", "transfer_in", "transfer_out"], required: true },
  ref: { type: String, default: null },
  note: { type: String, default: "", maxlength: 200 },
  by: { type: String, default: "" }, // who changed it, if a person did
  at: { type: Date, default: Date.now, index: -1 },
});

movementSchema.index({ ref: 1 });

const orderSchema = new Schema({
  idempotencyKey: { type: String, required: true, unique: true },
  storeId: { type: Schema.Types.ObjectId, required: true },
  customer: {
    id: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    address: { type: String, required: true, trim: true, maxlength: 240 },
    phone: { type: String, default: "", match: /^(\d{10})?$/ },
    location: { type: [Number], default: undefined }, // [lng, lat]
  },
  items: [
    {
      _id: false,
      sku: String,
      name: String,
      size: String,
      category: String,
      qty: Number,
      listPrice: Number, // catalog price
      unitPrice: Number, // price actually charged
    },
  ],
  total: { type: Number, required: true }, // after the coupon, with the tip
  // reserving         stock is being taken; lasts a moment
  // awaiting_payment  stock is held while the shopper pays online
  // capturing         the bank approved the payment and it is being collected
  // placed            sold
  // cancelled         never paid, or cancelled by the shopper; stock returned
  status: { type: String, enum: ["reserving", "awaiting_payment", "capturing", "placed", "cancelled"], default: "reserving" },
  payment: {
    method: { type: String, enum: ["cash", "online"], default: "cash" },
    providerOrderId: { type: String, default: null }, // Razorpay's order_...
    paymentId: { type: String, default: null }, // Razorpay's pay_...
    paidWith: { type: String, trim: true, maxlength: 20, default: null }, // upi, card, netbanking, wallet...
    refund: { type: String, enum: [null, "due", "sent"], default: null },
  },
  // Where a placed order is. Store staff move it on from the Orders screen.
  stage: { type: String, enum: ["received", "packing", "on_the_way", "delivered", "cancelled"], default: "received" },
  stageTimes: { type: Map, of: Date, default: {} },
  note: { type: String, trim: true, maxlength: 120, default: "" }, // for the delivery
  coupon: { code: { type: String, default: null }, discount: { type: Number, default: 0, min: 0 } },
  tip: { type: Number, default: 0, min: 0, max: 500 }, // for the rider, part of the total
  etaMinutes: { type: Number, default: null, min: 1, max: 240 }, // what the shopper was told, counted from placedAt
  feedback: { type: new Schema({ rating: { type: Number, min: 1, max: 5, required: true }, comment: { type: String, trim: true, maxlength: 300, default: "" }, at: Date }, { _id: false }), default: null },
  placedAt: { type: Date, default: Date.now, index: -1 },
  // Delivery to SurgeOps. Kept on the order so nothing is lost if SurgeOps is down.
  sync: {
    state: { type: String, enum: ["pending", "sent", "failed", "withdrawn"], default: "pending" },
    error: { type: String, default: null },
  },
});
orderSchema.index({ "sync.state": 1, status: 1, placedAt: 1 });

/** Someone who works at one store. The owner is in .env, not here. */
const workerSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  login: { type: String, required: true, unique: true, lowercase: true, trim: true },
  storeId: { type: Schema.Types.ObjectId, required: true },
  passwordHash: { type: String, required: true, select: false },
  passwordVersion: { type: Number, default: 1 }, // older sign-ins stop working when it changes
});

const transferSchema = new Schema({
  ref: { type: String, required: true, unique: true }, // the SurgeOps recommendation id
  fromStoreId: { type: Schema.Types.ObjectId, required: true },
  toStoreId: { type: Schema.Types.ObjectId, required: true },
  category: { type: String, required: true },
  requestedUnits: { type: Number, required: true },
  movedUnits: { type: Number, default: 0 },
  lines: [{ _id: false, sku: String, qty: Number }],
  status: { type: String, enum: ["moving", "done"], default: "moving" },
  at: { type: Date, default: Date.now },
});

module.exports = {
  Store: mongoose.model("Store", storeSchema),
  Product: mongoose.model("Product", productSchema),
  Stock: mongoose.model("Stock", stockSchema, "stock"),
  Movement: mongoose.model("Movement", movementSchema),
  Order: mongoose.model("Order", orderSchema),
  Transfer: mongoose.model("Transfer", transferSchema),
  Worker: mongoose.model("Worker", workerSchema),
};
