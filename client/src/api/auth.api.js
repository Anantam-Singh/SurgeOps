// api/auth.api.js
import { client } from "./client";

// Passwordless — every distinct email gets its own distinct, isolated account
// (see server/server/modules/auth/auth.controller.js emailLogin).
export const postEmailLogin = (email) => client.post("/api/auth/email", { email });

// Token must already be in localStorage under "surgeops_token" before calling
// this — client.js's authHeaders() reads it from there automatically.
export const getMe = () => client.get("/api/auth/me");
