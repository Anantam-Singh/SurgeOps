import { useEffect, useState, useCallback, useRef } from "react";

export function usePolling(fetcher, intervalMs = 20000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  // Hold the latest fetcher in a ref so an inline (non-memoized) fetcher from a
  // caller doesn't tear down and recreate the interval on every render.
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const refresh = useCallback(async () => {
    try {
      const result = await fetcherRef.current();
      setData(result);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let id = null;

    const start = () => {
      if (id === null) id = setInterval(refresh, intervalMs);
    };
    const stop = () => {
      if (id !== null) {
        clearInterval(id);
        id = null;
      }
    };

    // Don't poll while the tab is hidden — every background tab otherwise keeps
    // hitting the backend forever. Refresh immediately on return so the user
    // never sees stale data after switching back.
    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
      } else {
        refresh();
        start();
      }
    };

    refresh();
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refresh, intervalMs]);

  return { data, error, loading, refresh };
}
