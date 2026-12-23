import { useEffect, useState } from "react";
import { api, randomId, saved } from "./api";

export const fullAddress = (a) => [a.house, a.area].filter(Boolean).join(", ");

function readBook() {
  const { list = [], chosen = null, spot = null } = saved.read("addresses", {});
  // Addresses from before the map had one line of text and no place.
  return { list: list.map(({ address, ...a }) => ({ house: "", phone: "", location: null, area: address ?? "", ...a })), chosen, spot };
}

/**
 * Where to deliver: a saved address, or just a spot on the map until the
 * shopper fills in the rest. Kept in this browser; only the address chosen for
 * an order is sent with it.
 */
export function useAddresses() {
  const [book, setBook] = useState(readBook);
  const update = (next) => {
    saved.write("addresses", next);
    setBook(next);
  };
  const usable = book.list.find((a) => a.id === book.chosen && a.location) ?? null;
  return {
    list: book.list,
    chosen: usable,
    place: usable ?? book.spot, // { location, area }
    choose: (id) => update({ ...book, chosen: id, spot: null }),
    setSpot: (spot) => update({ ...book, chosen: null, spot }),
    save: (address) => {
      const entry = { ...address, id: address.id ?? randomId() };
      const known = book.list.some((a) => a.id === entry.id);
      update({ list: known ? book.list.map((a) => (a.id === entry.id ? entry : a)) : [...book.list, entry], chosen: entry.id, spot: null });
    },
    remove: (id) => {
      const gone = book.list.find((a) => a.id === id);
      const spot = book.chosen === id && gone?.location ? { location: gone.location, area: gone.area } : book.spot;
      update({ list: book.list.filter((a) => a.id !== id), chosen: book.chosen === id ? null : book.chosen, spot });
    },
  };
}

export const pointQuery = ([lng, lat]) => new URLSearchParams({ lng: lng.toFixed(6), lat: lat.toFixed(6) });

/**
 * The warehouse for a place: { store, distanceKm, inRange }, null while it is
 * being looked up. `keep` shows the last answer until the new one is here.
 */
export function useService(location, { keep = false } = {}) {
  const key = location ? pointQuery(location).toString() : null;
  const [answer, setAnswer] = useState(null); // { key, ...service } or { key, error }
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return setAnswer(null);
    let current = true;
    let timer;
    api(`/service?${key}`).then(
      (service) => current && setAnswer({ key, ...service }),
      (err) => {
        if (!current) return;
        setAnswer((last) => (keep && last?.store ? last : { key, error: err.message }));
        timer = setTimeout(() => setAttempt((n) => n + 1), 4000);
      }
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, attempt, keep]);
  return answer && (keep || answer.key === key) ? { ...answer, current: answer.key === key } : null;
}

/** The browser's own location, as [lng, lat]. */
export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("This browser can't share your location. Move the map to your address instead."));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve([coords.longitude, coords.latitude]),
      (err) =>
        reject(new Error(err.code === 1 ? "Location access is off for this site. Move the map to your address instead." : "Your location couldn't be found. Move the map to your address instead.")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}

export const km = (n) => (n < 0.95 ? `${Math.max(50, Math.round((n * 1000) / 50) * 50)} m` : `${n < 10 ? n.toFixed(1) : Math.round(n).toLocaleString("en-IN")} km`);
