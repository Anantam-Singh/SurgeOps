import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { getAreas } from "../api/areas.api";
import { getProducts } from "../api/products.api";
import { simulateBurst } from "../api/orders.api";
import { listSurges, runDetect, getAreaDemand } from "../api/surges.api";
import { listRecommendations, updateRecommendation } from "../api/recommendations.api";
import { getModelStatus, trainModel } from "../api/ml.api";
import { getInventoryStatus } from "../api/inventory.api";
import { getMe, postLogin, postRegister } from "../api/auth.api";
import { usePolling } from "../hooks/usePolling";

const PlatformContext = createContext(undefined);

const POLL_INTERVAL_MS = 20000;

const EMPTY = {
  areas: [],
  products: [],
  areaDemands: [],
  surgeAlerts: [],
  recommendations: [],
  mlStatus: null,
  inventoryStatus: null,
};

export const PlatformProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = localStorage.getItem("surgeops_user");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [data, setData] = useState(EMPTY);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [busy, setBusy] = useState(null); // "detect" | "simulate" | "train" | "auth" | null

  // Session hydration: OAuth redirects back with ?token=<jwt>; a token from a
  // previous visit is re-validated the same way.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("token");
    if (urlToken) {
      localStorage.setItem("surgeops_token", urlToken);
      window.history.replaceState({}, "", window.location.pathname);
    }
    if (!localStorage.getItem("surgeops_token")) return;

    getMe()
      .then((user) => {
        setCurrentUser(user);
        localStorage.setItem("surgeops_user", JSON.stringify(user));
      })
      .catch((err) => {
        // A server that is down or failing doesn't end the session.
        if (!err.status || err.status >= 500) return;
        setCurrentUser(null);
        localStorage.removeItem("surgeops_token");
        localStorage.removeItem("surgeops_user");
      });
  }, []);

  const refreshAll = useCallback(async () => {
    if (!localStorage.getItem("surgeops_token")) return;

    const [areas, products, areaDemands, surgeAlerts, recommendations, mlStatus, inventoryStatus] = await Promise.all([
      getAreas(),
      getProducts(),
      getAreaDemand(),
      listSurges({ status: "open" }),
      listRecommendations(),
      getModelStatus().catch(() => null),
      getInventoryStatus().catch(() => null),
    ]);

    setData({
      areas: areas || [],
      products: products || [],
      areaDemands: areaDemands || [],
      surgeAlerts: surgeAlerts || [],
      recommendations: recommendations || [],
      mlStatus,
      inventoryStatus,
    });
    setLastUpdated(new Date());
  }, []);

  const { refresh, error: refreshError } = usePolling(refreshAll, POLL_INTERVAL_MS);

  // Wraps an action so only one runs at a time and the view refreshes after.
  const withBusy = async (kind, fn) => {
    setBusy(kind);
    try {
      const result = await fn();
      await refresh();
      return result;
    } finally {
      setBusy(null);
    }
  };

  const runDetection = () => withBusy("detect", () => runDetect({}));

  const simulateSurge = (params) => withBusy("simulate", () => simulateBurst(params));

  const retrainModel = () => withBusy("train", () => trainModel());

  const setRecommendationStatus = async (id, status) => {
    const updated = await updateRecommendation(id, status);
    setData((prev) => ({
      ...prev,
      recommendations: prev.recommendations.map((r) => (r._id === id ? updated : r)),
    }));
  };

  const startSession = async (authCall) => {
    setBusy("auth");
    try {
      const { token, user } = await authCall();
      localStorage.setItem("surgeops_token", token);
      localStorage.setItem("surgeops_user", JSON.stringify(user));
      setCurrentUser(user);
      await refreshAll();
    } finally {
      setBusy(null);
    }
  };

  const login = (email, password) => startSession(() => postLogin(email, password));
  const register = (email, password) => startSession(() => postRegister(email, password));

  const logout = () => {
    setCurrentUser(null);
    localStorage.removeItem("surgeops_user");
    localStorage.removeItem("surgeops_token");
    setData(EMPTY);
    setLastUpdated(null);
  };

  return (
    <PlatformContext.Provider
      value={{
        currentUser,
        ...data,
        lastUpdated,
        refreshError,
        busy,
        refresh,
        runDetection,
        simulateSurge,
        retrainModel,
        setRecommendationStatus,
        login,
        register,
        logout,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
};

export const usePlatform = () => {
  const context = useContext(PlatformContext);
  if (context === undefined) {
    throw new Error("usePlatform must be used within a PlatformProvider");
  }
  return context;
};
