const { signToken, verifyToken } = require("./jwt");
const userRepository = require("../users/user.repository");
const { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } = require("./password");
const { checkNotLocked, countFailure, clearFailures } = require("./wrongPasswords");
const AppError = require("../../middleware/AppError");
const env = require("../../config/env");

const CLIENT_URL = env.CLIENT_URL || "http://localhost:3000";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// req.user was set by the passport strategy's verify callback (see passport.js)
function oauthCallback(req, res) {
  const token = signToken(req.user);
  res.redirect(`${CLIENT_URL}/?token=${token}`);
}

function authPayload(user, token) {
  return {
    token,
    user: {
      id: user._id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      provider: user.provider,
    },
  };
}

function validateCredentials({ email, password }) {
  if (!email || !EMAIL_RE.test(email)) {
    throw new AppError("VALIDATION_ERROR", "A valid email is required", 400);
  }
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      400
    );
  }
}

/**
 * Create an account, or set the password on an account that doesn't have one
 * yet (an OAuth-created account, or one from before passwords existed — see
 * user.repository.js: accounts are unified by email). Re-registering an email
 * that already has a password is refused; sign in instead.
 */
async function register(req, res, next) {
  try {
    if (!env.SIGN_UP) {
      throw new AppError("SIGN_UP_CLOSED", "New accounts are closed here. Ask the owner for access.", 403);
    }
    const { email, password } = req.body;
    validateCredentials({ email, password });

    const existing = await userRepository.findByEmailWithPassword(email);
    if (existing?.passwordHash) {
      throw new AppError("CONFLICT", "That email is already registered — sign in instead.", 409);
    }

    const passwordHash = await hashPassword(password);
    const user = existing
      ? await userRepository.setPasswordHash(existing._id, passwordHash)
      : await userRepository.createWithPassword({ email, passwordHash });

    res.status(201).json({ success: true, data: authPayload(user, signToken(user)), error: null });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    validateCredentials({ email, password });
    checkNotLocked(email);

    const user = await userRepository.findByEmailWithPassword(email);

    // An account that exists only through OAuth has no password to check.
    // Say so plainly rather than "wrong password", which would be a dead end.
    if (user && !user.passwordHash) {
      throw new AppError(
        "NO_PASSWORD_SET",
        "This account has no password yet. Sign in with Google/GitHub, or use Register to set one.",
        401
      );
    }

    // Generic message for both "no such account" and "wrong password" so the
    // endpoint can't be used to enumerate which emails are registered.
    const ok = user && (await verifyPassword(password, user.passwordHash));
    if (!ok) {
      countFailure(email);
      throw new AppError("INVALID_CREDENTIALS", "Incorrect email or password.", 401);
    }
    clearFailures(email);

    res.status(200).json({ success: true, data: authPayload(user, signToken(user)), error: null });
  } catch (err) {
    next(err);
  }
}

async function me(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!token) {
      throw new AppError("UNAUTHORIZED", "Missing bearer token", 401);
    }

    const payload = verifyToken(token);
    res.status(200).json({
      success: true,
      data: {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
        avatarUrl: payload.avatarUrl,
        provider: payload.provider,
      },
      error: null,
    });
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      return next(new AppError("UNAUTHORIZED", "Invalid or expired token", 401));
    }
    next(err);
  }
}

module.exports = { oauthCallback, register, login, me, CLIENT_URL };
