/**
 * migrate_dedupe_users.js
 * One-time repair for accounts that fragmented before login was unified by
 * email (see user.repository.js). For every email with more than one user
 * document, the doc owning the most areas is kept and the rest are merged into
 * it: their areas are re-pointed to the keeper (orders reference areaId, so they
 * follow automatically) and the emptied duplicate docs are deleted.
 *
 * Idempotent — safe to run repeatedly. Usage: npm run migrate:dedupe-users
 */

const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);
require("dotenv").config();
const mongoose = require("mongoose");

const User = require("../modules/users/user.model");
const Area = require("../modules/areas/area.model");

async function run() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is not set (see server/.env.example)");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);
  console.log("Connected to MongoDB");

  const users = await User.find({}).lean();

  // Group by normalized email (users without an email can't be merged safely).
  const byEmail = new Map();
  for (const u of users) {
    const email = (u.email || "").trim().toLowerCase();
    if (!email) continue;
    if (!byEmail.has(email)) byEmail.set(email, []);
    byEmail.get(email).push(u);
  }

  let mergedGroups = 0;
  let reassignedAreas = 0;
  let deletedUsers = 0;

  for (const [email, group] of byEmail) {
    if (group.length < 2) continue;

    // Pick the keeper: most areas, tie-broken by oldest document.
    const withCounts = await Promise.all(
      group.map(async (u) => ({ u, areas: await Area.countDocuments({ ownerId: u._id.toString() }) }))
    );
    withCounts.sort((a, b) => b.areas - a.areas || new Date(a.u.createdAt) - new Date(b.u.createdAt));
    const keeper = withCounts[0].u;
    const dups = withCounts.slice(1).map((x) => x.u);

    for (const dup of dups) {
      const res = await Area.updateMany(
        { ownerId: dup._id.toString() },
        { $set: { ownerId: keeper._id.toString() } }
      );
      reassignedAreas += res.modifiedCount || 0;
      await User.deleteOne({ _id: dup._id });
      deletedUsers += 1;
    }
    mergedGroups += 1;
    console.log(`Merged ${dups.length} duplicate(s) of ${email} into ${keeper._id}`);
  }

  console.log(
    `Done. Merged groups: ${mergedGroups}, areas reassigned: ${reassignedAreas}, duplicate users deleted: ${deletedUsers}`
  );
  await mongoose.connection.close();
}

run().catch((err) => {
  console.error("Dedupe migration failed:", err);
  process.exit(1);
});
