require("dotenv").config({ quiet: true });

// Render tells an app its own address.
const CLIENT_URL = process.env.CLIENT_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3200";
const onThisComputer = URL.canParse(CLIENT_URL) && ["localhost", "127.0.0.1"].includes(new URL(CLIENT_URL).hostname);

module.exports = {
  PORT: Number(process.env.PORT) || 5200,
  INTEGRATION_KEY: process.env.INTEGRATION_KEY,
  INVENTORY_API_URL: process.env.INVENTORY_API_URL || "http://localhost:5100",
  SURGEOPS_API_URL: process.env.SURGEOPS_API_URL || "http://localhost:5000",
  CLIENT_URL,
  SURGE_PRICING: (process.env.SURGE_PRICING || "on").toLowerCase() !== "off",
  // A place is served by its nearest warehouse, if that is at most this far away.
  DELIVERY_RADIUS_KM: Number(process.env.DELIVERY_RADIUS_KM) || 5,
  // For the delivery time shoppers see: packing, then riding at this speed.
  PACKING_MINUTES: Number(process.env.PACKING_MINUTES) || 5,
  RIDER_KMH: Number(process.env.RIDER_KMH) || 20,
  // "off" turns address lookup off; shoppers then type the address under the map.
  GEOCODER_URL: (process.env.GEOCODER_URL || "https://nominatim.openstreetmap.org").replace(/^off$/i, "").replace(/\/$/, ""),
  MAP_TILE_URL: process.env.MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  // Online payment is offered only when both are set.
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID?.trim() || "",
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET?.trim() || "",
  // Without keys, payments can be tried out with pretend money. Only while the
  // website is on this computer, so nobody can order from a real shop for free.
  PRACTICE_PAYMENTS: onThisComputer && process.env.NODE_ENV !== "production" && (process.env.PRACTICE_PAYMENTS || "on").toLowerCase() !== "off",
  RAZORPAY_API_URL: process.env.RAZORPAY_API_URL || "https://api.razorpay.com", // changed only by tests
};
