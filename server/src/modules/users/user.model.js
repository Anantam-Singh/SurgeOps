/**
 * user.model.js
 * No passwords stored. Each document is created under one (provider, providerId)
 * pair, but accounts are unified by email at login time (see user.repository.js):
 * the same email address resolves to a single account whether the person signs
 * in via passwordless email or via Google/GitHub, so their data never fragments
 * across a separate doc per login method. Different email addresses remain fully
 * isolated from one another.
 */

const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ["google", "github", "email"], required: true },
    providerId: { type: String, required: true },
    email: { type: String, trim: true, lowercase: true },
    // scrypt hash for the email sign-in path (see auth/password.js). `select:
    // false` keeps it out of every ordinary query result — the login path opts
    // back in explicitly. Accounts created purely via OAuth have none.
    passwordHash: { type: String, select: false },
    name: { type: String, trim: true },
    avatarUrl: { type: String },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true }
);

userSchema.index({ provider: 1, providerId: 1 }, { unique: true });

module.exports = mongoose.model("User", userSchema);
