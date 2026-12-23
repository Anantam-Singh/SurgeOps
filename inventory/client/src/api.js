import { useCallback, useEffect, useRef, useState } from "react";

const BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? "" : "http://localhost:5100");
const TOKEN_KEY = "stockroom_token";

export const session = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export async function api(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${BASE_URL}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.get() ?? ""}` },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the inventory server. Check that it is running.");
  }
  const json = await res.json().catch(() => null);
  if (json?.success) return json.data;
  if (res.status === 401 && path !== "/login") {
    session.clear();
    window.dispatchEvent(new Event("signed-out"));
  }
  throw new Error(json?.error?.message ?? `The inventory server answered with status ${res.status}.`);
}

/** Loads `path` now and every `everyMs` while the tab is visible. */
export function useLive(path, everyMs = 5000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const current = useRef(path);
  current.current = path;

  const reload = useCallback(async () => {
    try {
      const next = await api(path);
      if (current.current !== path) return; // a newer request replaced this one
      setData(next);
      setError(null);
    } catch (err) {
      if (current.current === path) setError(err.message);
    }
  }, [path]);

  useEffect(() => {
    reload();
    const timer = setInterval(() => !document.hidden && reload(), everyMs);
    return () => clearInterval(timer);
  }, [reload, everyMs]);

  return { data, error, reload };
}

export const rupees = (n) => `₹${Number(n).toLocaleString("en-IN")}`;
export const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const plural = (n, word) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

export function when(value) {
  const date = new Date(value);
  const time = date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${time}`;
}

/** crypto.randomUUID only exists on https and localhost; this works everywhere. */
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
