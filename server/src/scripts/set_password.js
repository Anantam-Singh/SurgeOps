/**
 * set_password.js
 * Set (or reset) the password on an existing account — for accounts created
 * before passwords existed, or created via Google/GitHub, or simply forgotten.
 * The plaintext is never stored: only the scrypt hash (see auth/password.js).
 *
 * Usage:
 *   npm run set-password -- --email=you@example.com --password='your password'
 *
 * Prefer quoting the password so the shell doesn't reinterpret it. Note it will
 * appear in your shell history — change it from the app afterwards if that
 * matters to you.
 */

const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);
require("dotenv").config();
const mongoose = require("mongoose");

const User = require("../modules/users/user.model");
const { hashPassword, MIN_PASSWORD_LENGTH } = require("../modules/auth/password");

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

const EMAIL = (arg("email") || "").trim().toLowerCase();
const PASSWORD = arg("password");

async function run() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is not set (see server/.env.example)");
    process.exit(1);
  }
  if (!EMAIL || !PASSWORD) {
    console.error("Usage: npm run set-password -- --email=you@example.com --password='your password'");
    process.exit(1);
  }
  if (PASSWORD.length < MIN_PASSWORD_LENGTH) {
    console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);

  const user = await User.findOne({ email: EMAIL });
  if (!user) {
    console.error(`No account found for ${EMAIL}.`);
    process.exit(1);
  }

  user.passwordHash = await hashPassword(PASSWORD);
  await user.save();

  console.log(`Password set for ${EMAIL} — you can now sign in with email + password.`);
  await mongoose.connection.close();
}

run().catch((err) => {
  console.error("Failed to set password:", err);
  process.exit(1);
});
