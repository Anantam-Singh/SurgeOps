/**
 * password.js
 * Password hashing for the email sign-in path.
 *
 * Uses scrypt from Node's built-in crypto — a memory-hard KDF, so no external
 * dependency is needed and there is no native build step. Each hash carries its
 * own random salt and its parameters, so the cost can be raised later without
 * invalidating existing hashes.
 *
 * Stored format:  scrypt$<N>$<r>$<p>$<salt-b64>$<hash-b64>
 */

const crypto = require("crypto");
const { promisify } = require("util");

const scrypt = promisify(crypto.scrypt);

// N=16384, r=8 => ~16 MiB per hash, comfortably under Node's 32 MiB maxmem
// default while still being expensive to brute-force.
const N = 16384;
const R = 8;
const P = 1;
const KEY_LEN = 64;
const SALT_BYTES = 16;

const MIN_PASSWORD_LENGTH = 8;

async function hashPassword(plain) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = await scrypt(plain, salt, KEY_LEN, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64"), derived.toString("base64")].join("$");
}

/**
 * Constant-time verification. Returns false (never throws) for a missing or
 * malformed stored hash, so callers can treat "no password set" and "wrong
 * password" uniformly where they want to.
 */
async function verifyPassword(plain, stored) {
  if (!plain || typeof stored !== "string") return false;

  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const [, n, r, p, saltB64, hashB64] = parts;
  const salt = Buffer.from(saltB64, "base64");
  const expected = Buffer.from(hashB64, "base64");
  if (salt.length === 0 || expected.length === 0) return false;

  let derived;
  try {
    derived = await scrypt(plain, salt, expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  } catch {
    return false;
  }

  return crypto.timingSafeEqual(derived, expected);
}

module.exports = { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH };
