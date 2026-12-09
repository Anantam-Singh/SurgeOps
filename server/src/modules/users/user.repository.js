/**
 * user.repository.js
 * ONLY this file touches Mongoose/MongoDB for the users module.
 *
 * Accounts are unified by email: a given email address resolves to a single
 * user document regardless of whether the person signs in via passwordless
 * email or via Google/GitHub OAuth (all of which carry the same email). This
 * prevents the same person's data from fragmenting across a separate doc per
 * login method. The first login for an email creates the doc; later logins
 * through any method find it by email and reuse it.
 */

const User = require("./user.model");

function normalizeEmail(email) {
  return email ? email.trim().toLowerCase() : email;
}

async function findByEmail(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  return User.findOne({ email: normalized });
}

async function upsertByProvider({ provider, providerId, email, name, avatarUrl }) {
  // Link to the existing account for this email if one exists (created by any
  // login method), refreshing its display fields without rewriting the stored
  // provider identity it was first created under.
  const linked = await findByEmail(email);
  if (linked) {
    const updates = {};
    if (name) updates.name = name;
    if (avatarUrl) updates.avatarUrl = avatarUrl;
    if (Object.keys(updates).length) {
      await User.updateOne({ _id: linked._id }, { $set: updates });
      Object.assign(linked, updates);
    }
    return linked;
  }

  return User.findOneAndUpdate(
    { provider, providerId },
    { $set: { email: normalizeEmail(email), name, avatarUrl } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
  );
}

async function upsertByEmail(email) {
  const normalized = normalizeEmail(email);

  // Reuse the email's existing account (it may have been created via OAuth).
  const linked = await findByEmail(normalized);
  if (linked) return linked;

  return User.findOneAndUpdate(
    { provider: "email", providerId: normalized },
    { $set: { email: normalized } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
  );
}

/** passwordHash is `select: false` on the model — opt back in for the login path. */
async function findByEmailWithPassword(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  return User.findOne({ email: normalized }).select("+passwordHash");
}

async function setPasswordHash(id, passwordHash) {
  return User.findByIdAndUpdate(id, { $set: { passwordHash } }, { returnDocument: "after" });
}

async function createWithPassword({ email, passwordHash, name }) {
  const normalized = normalizeEmail(email);
  return User.create({
    provider: "email",
    providerId: normalized,
    email: normalized,
    name,
    passwordHash,
  });
}

module.exports = {
  upsertByProvider,
  upsertByEmail,
  findByEmail,
  findByEmailWithPassword,
  setPasswordHash,
  createWithPassword,
};
