// api/auth.api.js
import { client } from "./client";

// Email + password. The password is verified server-side against a scrypt hash
// (see server/src/modules/auth/password.js) — it is never stored in the client.
export const postLogin = (email, password) => client.post("/api/auth/login", { email, password });

// Creates the account, or sets the password on an account that doesn't have one
// yet (e.g. one created earlier via Google/GitHub).
export const postRegister = (email, password) => client.post("/api/auth/register", { email, password });

// Token must already be in localStorage under "surgeops_token" before calling
// this — client.js's authHeaders() reads it from there automatically.
export const getMe = () => client.get("/api/auth/me");
