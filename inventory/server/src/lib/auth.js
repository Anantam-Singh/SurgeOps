/**
 * Who may use the console. The owner (ADMIN_EMAIL in .env) sees every store.
 * Workers are added by the owner and belong to one store: `storeFor` is what
 * keeps them there, whatever a request asks for.
 */
const crypto = require("crypto");
const { promisify } = require("util");
const jwt = require("jsonwebtoken");
const config = require("../config");
const { Worker } = require("../models");
const { AppError } = require("./errors");

const scrypt = promisify(crypto.scrypt);
const MAX_FAILURES = 8;
const LOCK_MS = 10 * 60 * 1000;

const digest = (value) => crypto.createHash("sha256").update(String(value ?? "")).digest();
/** Constant-time comparison that doesn't leak length. */
const sameSecret = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

async function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return `${salt}:${(await scrypt(String(password), salt, 32)).toString("hex")}`;
}
async function passwordMatches(password, stored) {
  return sameSecret(await hashPassword(password, stored.split(":")[0]), stored);
}

/** Wrong passwords per login; after MAX_FAILURES that login waits LOCK_MS. */
const failures = new Map();
function checkNotLocked(login) {
  for (const [key, { until }] of failures) if (until < Date.now()) failures.delete(key);
  if ((failures.get(login)?.count ?? 0) >= MAX_FAILURES) throw new AppError("TOO_MANY_TRIES", "Too many wrong passwords. Try again in 10 minutes.", 429);
}
const countFailure = (login) => failures.set(login, { count: (failures.get(login)?.count ?? 0) + 1, until: Date.now() + LOCK_MS });

const tokenFor = (claims) => ({ token: jwt.sign(claims, config.JWT_SECRET, { expiresIn: "12h" }) });

async function signIn(name, password) {
  const login = String(name ?? "").trim().toLowerCase().slice(0, 120);
  checkNotLocked(login);
  if (sameSecret(login, config.ADMIN_EMAIL.toLowerCase())) {
    if (sameSecret(password, config.ADMIN_PASSWORD)) return failures.delete(login), tokenFor({ sub: "owner" });
  } else {
    const worker = await Worker.findOne({ login }).select("+passwordHash").lean();
    // The same work for a login that doesn't exist, so timing doesn't tell.
    const matches = await passwordMatches(password, worker?.passwordHash ?? "none:none");
    if (worker && matches) return failures.delete(login), tokenFor({ sub: worker._id.toString(), v: worker.passwordVersion });
  }
  countFailure(login);
  throw new AppError("INVALID_CREDENTIALS", "Wrong login or password.", 401);
}

/**
 * Sets req.user. A worker is looked up every time, so being removed, moved to
 * another store or given a new password counts at once.
 */
async function requireUser(req, res, next) {
  const signInAgain = new AppError("UNAUTHORIZED", "Sign in again to continue.", 401);
  let claims;
  try {
    claims = jwt.verify((req.headers.authorization || "").replace(/^Bearer /, ""), config.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    throw signInAgain;
  }
  if (claims.sub === "owner") {
    req.user = { role: "owner", name: "Owner", storeId: null };
    return next();
  }
  const worker = /^[a-f0-9]{24}$/.test(claims.sub) ? await Worker.findById(claims.sub).lean() : null;
  if (!worker || worker.passwordVersion !== claims.v) throw signInAgain;
  req.user = { role: "worker", name: worker.name, storeId: worker.storeId.toString() };
  next();
}

function requireOwner(req, res, next) {
  next(req.user.role === "owner" ? undefined : new AppError("OWNER_ONLY", "Only the owner can do this.", 403));
}

/** The store a request is about: any for the owner, only their own for a worker. */
function storeFor(user, asked) {
  const storeId = typeof asked === "string" && asked ? asked : null;
  if (user.role === "owner") return storeId;
  if (storeId && storeId !== user.storeId) throw new AppError("OTHER_STORE", "You can only work in your own store.", 403);
  return user.storeId;
}

/** Server-to-server calls from the shop and SurgeOps. */
function requireIntegrationKey(req, res, next) {
  if (sameSecret(req.headers["x-integration-key"], config.INTEGRATION_KEY)) return next();
  next(new AppError("UNAUTHORIZED", "Missing or wrong integration key.", 401));
}

module.exports = { signIn, hashPassword, requireUser, requireOwner, storeFor, requireIntegrationKey };
