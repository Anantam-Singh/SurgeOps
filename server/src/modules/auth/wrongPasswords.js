/**
 * Stops password guessing: after MAX_FAILURES wrong passwords, that email has
 * to wait LOCK_MS. Kept in memory, so a restart forgets it.
 */
const AppError = require("../../middleware/AppError");

const MAX_FAILURES = 8;
const LOCK_MS = 10 * 60 * 1000;

const failures = new Map(); // email -> { count, until }
const keyOf = (email) => email.trim().toLowerCase().slice(0, 254);

function checkNotLocked(email, now = Date.now()) {
  for (const [key, { until }] of failures) if (until < now) failures.delete(key);
  if ((failures.get(keyOf(email))?.count ?? 0) >= MAX_FAILURES) {
    throw new AppError("TOO_MANY_TRIES", "Too many wrong passwords. Try again in 10 minutes.", 429);
  }
}

function countFailure(email, now = Date.now()) {
  const key = keyOf(email);
  failures.set(key, { count: (failures.get(key)?.count ?? 0) + 1, until: now + LOCK_MS });
}

const clearFailures = (email) => failures.delete(keyOf(email));

module.exports = { checkNotLocked, countFailure, clearFailures, MAX_FAILURES, LOCK_MS };
