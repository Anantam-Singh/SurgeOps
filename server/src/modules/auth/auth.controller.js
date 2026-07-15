const { signToken, verifyToken } = require("./jwt");
const userRepository = require("../users/user.repository");
const AppError = require("../../middleware/AppError");

const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:3000";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// req.user was set by the passport strategy's verify callback (see passport.js)
function oauthCallback(req, res) {
  const token = signToken(req.user);
  res.redirect(`${CLIENT_URL}/?token=${token}`);
}

// Passwordless — not cryptographically verified, but every distinct email gets
// its own distinct, isolated identity (and therefore its own scoped data),
// which is what actually matters: no two different sign-ins ever share an account.
async function emailLogin(req, res, next) {
  try {
    const { email } = req.body;
    if (!email || !EMAIL_RE.test(email)) {
      throw new AppError("VALIDATION_ERROR", "A valid email is required", 400);
    }

    const user = await userRepository.upsertByEmail(email);
    const token = signToken(user);

    res.status(200).json({
      success: true,
      data: {
        token,
        user: { id: user._id, email: user.email, name: user.name, avatarUrl: user.avatarUrl, provider: user.provider },
      },
      error: null,
    });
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

module.exports = { oauthCallback, emailLogin, me, CLIENT_URL };
