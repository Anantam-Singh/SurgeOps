const test = require("node:test");
const assert = require("node:assert/strict");

const { checkNotLocked, countFailure, clearFailures, MAX_FAILURES, LOCK_MS } = require("../src/modules/auth/wrongPasswords");

const NOW = Date.UTC(2026, 11, 23);

test("password guessing is stopped after a few tries, for that email only", () => {
  for (let i = 0; i < MAX_FAILURES; i++) {
    checkNotLocked("asha@example.test", NOW);
    countFailure("Asha@example.test ", NOW); // the same account however it is typed
  }
  assert.throws(() => checkNotLocked("asha@example.test", NOW), { code: "TOO_MANY_TRIES" });
  checkNotLocked("ravi@example.test", NOW);
  checkNotLocked("asha@example.test", NOW + LOCK_MS + 1); // and only for a while
});

test("signing in correctly forgets the earlier mistakes", () => {
  for (let i = 0; i < MAX_FAILURES - 1; i++) countFailure("mira@example.test", NOW);
  clearFailures("mira@example.test");
  countFailure("mira@example.test", NOW);
  checkNotLocked("mira@example.test", NOW);
});
