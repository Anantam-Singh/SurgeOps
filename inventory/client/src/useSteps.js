import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

const REST_MS = 700;

/**
 * + and − change the number at once; the taps are added up and saved together
 * when the person pauses. `pending` is what isn't in the server's numbers yet.
 */
export function useSteps(storeId, reload) {
  const [pending, setPending] = useState({});
  const [error, setError] = useState(null);
  const taps = useRef({}); // sku -> { units, timer }
  const shift = (sku, by) => setPending(({ [sku]: now = 0, ...rest }) => (now + by ? { ...rest, [sku]: now + by } : rest));

  const save = useCallback(
    async (sku) => {
      const { units, timer } = taps.current[sku] ?? {};
      clearTimeout(timer);
      delete taps.current[sku];
      if (!units) return;
      try {
        await api("/stock/adjust", { method: "POST", body: { storeId, sku, action: units > 0 ? "received" : "written_off", units: Math.abs(units) } });
        setError(null);
      } catch (err) {
        setError(err.message);
      }
      await reload();
      shift(sku, -units);
    },
    [storeId, reload]
  );

  // Leaving the screen saves what was tapped, straight away.
  useEffect(() => () => Object.keys(taps.current).forEach(save), [save]);
  useEffect(() => {
    const ask = (e) => Object.keys(taps.current).length && e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);

  function tap(sku, by) {
    const now = taps.current[sku] ?? { units: 0 };
    clearTimeout(now.timer);
    taps.current[sku] = { units: now.units + by, timer: setTimeout(() => save(sku), REST_MS) };
    shift(sku, by);
  }
  return { pending, tap, error };
}
