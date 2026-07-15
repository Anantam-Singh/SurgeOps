/**
 * user.repository.js
 * ONLY this file touches Mongoose/MongoDB for the users module.
 */

const User = require("./user.model");

async function upsertByProvider({ provider, providerId, email, name, avatarUrl }) {
  return User.findOneAndUpdate(
    { provider, providerId },
    { $set: { email, name, avatarUrl } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
  );
}

async function upsertByEmail(email) {
  const normalized = email.trim().toLowerCase();
  return User.findOneAndUpdate(
    { provider: "email", providerId: normalized },
    { $set: { email: normalized } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
  );
}

module.exports = { upsertByProvider, upsertByEmail };
