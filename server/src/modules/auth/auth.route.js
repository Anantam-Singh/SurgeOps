/**
 * auth.route.js
 * HTTP surface for /api/auth. Two ways in — Google/GitHub OAuth (see
 * modules/auth/passport.js) or email + password (scrypt-hashed, see
 * modules/auth/password.js) — both ending in the same JWT via jwt.js.
 */

const express = require("express");
const router = express.Router();
const passport = require("./passport");
const authController = require("./auth.controller");

const CLIENT_URL = authController.CLIENT_URL;

router.get("/google", passport.authenticate("google", { scope: ["profile", "email"], session: false }));
router.get(
  "/google/callback",
  passport.authenticate("google", { session: false, failureRedirect: `${CLIENT_URL}/?authError=google` }),
  authController.oauthCallback
);

router.get("/github", passport.authenticate("github", { scope: ["user:email"], session: false }));
router.get(
  "/github/callback",
  passport.authenticate("github", { session: false, failureRedirect: `${CLIENT_URL}/?authError=github` }),
  authController.oauthCallback
);

router.post("/register", authController.register); // POST /api/auth/register — { email, password }
router.post("/login", authController.login); // POST /api/auth/login — { email, password }
router.get("/me", authController.me); // GET /api/auth/me — Authorization: Bearer <jwt>

module.exports = router;
