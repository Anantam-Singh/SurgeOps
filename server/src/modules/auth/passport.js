/**
 * passport.js
 * Registers the Google and GitHub OAuth2 strategies. Stateless — no sessions,
 * no serializeUser/deserializeUser — every route using these calls
 * passport.authenticate(strategy, { session: false }) and the resulting
 * profile is upserted into the users collection, then handed to the route
 * as req.user for the callback controller to JWT-sign.
 */

const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const GitHubStrategy = require("passport-github2").Strategy;
const userRepository = require("../users/user.repository");

const env = require("../../config/env");

const SERVER_BASE_URL = env.SERVER_BASE_URL || `http://localhost:${env.PORT}`;

async function upsertOAuthUser(profile) {
  return userRepository.upsertByProvider({
    provider: profile.provider,
    providerId: profile.id,
    email: profile.emails?.[0]?.value,
    name: profile.displayName || profile.username,
    avatarUrl: profile.photos?.[0]?.value,
  });
}

function verifyCallback(accessToken, refreshToken, profile, done) {
  upsertOAuthUser(profile)
    .then((user) => done(null, user))
    .catch((err) => done(err));
}

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: `${SERVER_BASE_URL}/api/auth/google/callback`,
      },
      verifyCallback
    )
  );
} else {
  console.warn("GOOGLE_CLIENT_ID/SECRET not set — /api/auth/google will be unavailable");
}

if (process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) {
  passport.use(
    new GitHubStrategy(
      {
        clientID: process.env.GITHUB_CLIENT_ID,
        clientSecret: process.env.GITHUB_CLIENT_SECRET,
        callbackURL: `${SERVER_BASE_URL}/api/auth/github/callback`,
      },
      verifyCallback
    )
  );
} else {
  console.warn("GITHUB_CLIENT_ID/SECRET not set — /api/auth/github will be unavailable");
}

module.exports = passport;
