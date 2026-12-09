const test = require("node:test");
const assert = require("node:assert/strict");

const { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } = require("../src/modules/auth/password");

test("a hash verifies against its own password", async () => {
  const hash = await hashPassword("correct horse battery");
  assert.equal(await verifyPassword("correct horse battery", hash), true);
});

test("a wrong password does not verify", async () => {
  const hash = await hashPassword("correct horse battery");
  assert.equal(await verifyPassword("Correct horse battery", hash), false);
  assert.equal(await verifyPassword("wrong", hash), false);
  assert.equal(await verifyPassword("", hash), false);
});

test("the plaintext never appears in the stored hash", async () => {
  const secret = "supersecretvalue";
  const hash = await hashPassword(secret);
  assert.equal(hash.includes(secret), false);
});

test("the same password hashes differently each time (random salt)", async () => {
  const a = await hashPassword("same-password");
  const b = await hashPassword("same-password");
  assert.notEqual(a, b);
  // ...but both still verify
  assert.equal(await verifyPassword("same-password", a), true);
  assert.equal(await verifyPassword("same-password", b), true);
});

test("hash records its algorithm and parameters", async () => {
  const hash = await hashPassword("whatever-goes-here");
  const parts = hash.split("$");
  assert.equal(parts.length, 6);
  assert.equal(parts[0], "scrypt");
  assert.ok(Number(parts[1]) >= 16384, "cost parameter N should be at least 16384");
});

test("verifyPassword returns false for missing/malformed stored hashes, never throws", async () => {
  assert.equal(await verifyPassword("pw", undefined), false);
  assert.equal(await verifyPassword("pw", null), false);
  assert.equal(await verifyPassword("pw", ""), false);
  assert.equal(await verifyPassword("pw", "not-a-hash"), false);
  assert.equal(await verifyPassword("pw", "bcrypt$1$2$3$4$5"), false);
  assert.equal(await verifyPassword("pw", "scrypt$16384$8$1$$"), false);
});

test("minimum password length is enforced at 8 or more", () => {
  assert.ok(MIN_PASSWORD_LENGTH >= 8);
});
