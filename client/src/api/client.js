// api/client.js
// Real HTTP client for the SurgeOps backend. Unwraps the standard
// { success, data, error } envelope every backend route responds with
// (see server/server/middleware/errorHandler.js) and throws a plain Error
// carrying the backend's error code/message on failure.

export const BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? "" : "http://localhost:5000");

function buildUrl(url, params) {
  const full = new URL(url, BASE_URL);
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        full.searchParams.set(key, value);
      }
    });
  }
  return full.toString();
}

// Most routes are account-scoped (see server/server/middleware/requireAuth.js) —
// every request needs to identify who's asking, or the backend has no way to
// know whose areas/orders/surges/recommendations to return.
function authHeaders() {
  const token = localStorage.getItem("surgeops_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function handleResponse(res) {
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error(`Request failed with status ${res.status}`);
  }

  if (!res.ok || body.success === false) {
    const message = body?.error?.message || `Request failed with status ${res.status}`;
    const error = new Error(message);
    error.code = body?.error?.code || "UNKNOWN_ERROR";
    error.status = res.status;
    throw error;
  }

  return body.data;
}

export const client = {
  get: async (url, config) => {
    const res = await fetch(buildUrl(url, config?.params), { method: "GET", headers: authHeaders() });
    return handleResponse(res);
  },
  post: async (url, body) => {
    const res = await fetch(buildUrl(url), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body ?? {}),
    });
    return handleResponse(res);
  },
  patch: async (url, body) => {
    const res = await fetch(buildUrl(url), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body ?? {}),
    });
    return handleResponse(res);
  },
  delete: async (url) => {
    const res = await fetch(buildUrl(url), { method: "DELETE", headers: authHeaders() });
    return handleResponse(res);
  },
};

export default client;
