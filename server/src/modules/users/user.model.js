/**
 * user.model.js
 * No passwords stored. A user is uniquely identified by (provider, providerId).
 * provider "google"/"github" = real OAuth identity, verified by the provider.
 * provider "email" = passwordless identity keyed on the email itself (providerId
 * === lowercased email) — not cryptographically verified, but still a distinct,
 * stable identity so different email addresses never share account-scoped data.
 */

const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ["google", "github", "email"], required: true },
    providerId: { type: String, required: true },
    email: { type: String, trim: true, lowercase: true },
    name: { type: String, trim: true },
    avatarUrl: { type: String },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true }
);

userSchema.index({ provider: 1, providerId: 1 }, { unique: true });

module.exports = mongoose.model("User", userSchema);
