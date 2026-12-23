const BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? "" : "http://localhost:5200");

export async function api(path, { method = "GET", body } = {}) {
  let json;
  try {
    const res = await fetch(`${BASE_URL}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    json = await res.json();
  } catch {
    throw new Error("Can't reach the shop. Check your connection and try again.");
  }
  if (json.success) return json.data;
  throw Object.assign(new Error(json.error.message), { code: json.error.code, data: json.data });
}

export const rupees = (n) => `₹${Number(n).toLocaleString("en-IN")}`;
export const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** localStorage that never throws and falls back to `initial`. */
export const saved = {
  read(key, initial) {
    try {
      return JSON.parse(localStorage.getItem(`jhatpat_${key}`)) ?? initial;
    } catch {
      return initial;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(`jhatpat_${key}`, JSON.stringify(value));
    } catch {
      /* private browsing: the cart just won't survive a reload */
    }
  },
};

/** crypto.randomUUID only exists on https and localhost; this works everywhere. */
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
