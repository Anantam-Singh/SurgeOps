import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from "react";
import { getAreas, registerArea, adjustAreaStock } from "../api/areas.api";
import { getProducts } from "../api/products.api";
import { getOrders, createOrder, simulateBurst } from "../api/orders.api";
import { listSurges, runDetect } from "../api/surges.api";
import { listRecommendations, updateRecommendation } from "../api/recommendations.api";
import { getAreaDemand } from "../api/analytics.api";
import { getMe, postLogin, postRegister } from "../api/auth.api";
import { usePolling } from "../hooks/usePolling";

const PlatformContext = createContext(undefined);

const BAND_THRESHOLDS = { watch: 20, warning: 40, high: 60, critical: 100 };
const POLL_INTERVAL_MS = 20000;
const POST_ACTION_SETTLE_MS = 900; // detection runs via a fire-and-forget server hook; give it a beat

function normalizeOrder(order, productsBySku) {
  const items = (order.items || []).map((item) => ({
    ...item,
    name: productsBySku[item.sku]?.name || item.sku,
    price: productsBySku[item.sku]?.unitPrice ?? 0,
  }));
  return {
    ...order,
    items,
    total: order.totalAmount ?? order.total ?? 0,
    createdAt: order.placedAt ?? order.createdAt,
    eventTags: order.eventTags || [],
  };
}

// Without per-category stock, the recommendation engine can never compute a
// deficit/surplus for a new outlet (transferQty always comes out 0). Split
// ~25% of total capacity across categories, stocked to 70% so a new outlet
// starts viable as both a transfer source and target.
function buildDefaultCategoryStock(maxUnits, categories) {
  const perCategoryMax = Math.round((maxUnits * 0.25) / (categories.length || 1));
  return Object.fromEntries(
    categories.map((cat) => [cat, { maxUnits: perCategoryMax, currentUnits: Math.round(perCategoryMax * 0.7) }])
  );
}

// Outlets are spread out around a fixed Bengaluru reference point by index —
// matches the layout scripts/seed.js uses for the demo account's areas.
function buildOutletGeo(index) {
  const offsetLng = index * 0.02 - 0.04;
  const offsetLat = index * 0.015 - 0.03;
  return { type: "Point", coordinates: [77.6245 + offsetLng, 12.9352 + offsetLat] };
}

export const PlatformProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem("surgeops_user");
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  const [products, setProducts] = useState([]);
  const [areas, setAreas] = useState([]);
  const [orders, setOrders] = useState([]);
  const [areaDemands, setAreaDemands] = useState([]);
  const [surgeAlerts, setSurgeAlerts] = useState([]);
  const [recommendations, setRecommendations] = useState([]);

  const [surgeSensitivity, setSurgeSensitivity] = useState("high");
  const [aiEnabled, setAiEnabled] = useState(true);
  const [simulateInsufficientBaseline, setSimulateInsufficientBaseline] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [detectError, setDetectError] = useState(null);

  // Kept up to date so order-submission can enrich {sku, qty} with the category
  // the backend requires, without forcing every caller to look products up itself.
  const productsBySkuRef = useRef({});

  // Session hydration: the backend redirects back here with ?token=<jwt> after a
  // successful Google/GitHub login (see AuthView.jsx + server/modules/auth), or a
  // token from a previous visit (email or OAuth login — both produce the same JWT
  // shape) is re-validated the same way. Every account's data is strictly scoped
  // to whichever identity this resolves to — see server/middleware/requireAuth.js.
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
      .catch(() => {
        setCurrentUser(null);
        localStorage.removeItem("surgeops_token");
        localStorage.removeItem("surgeops_user");
      });
  }, []);

  const refreshAll = useCallback(async () => {
    // Every endpoint below is account-scoped and requires a token — nothing to
    // fetch (and nothing worth 401-spamming the backend for) before login.
    if (!localStorage.getItem("surgeops_token")) return;

    // The orders table only needs recent activity — bounding it keeps the poll
    // payload small regardless of how much historical data the DB has accumulated.
    // NOTE: this 2-day view window is intentionally narrower than the server's
    // ~5-day surge baseline (surge.service BASELINE_LOOKBACK_DAYS) and ML lookback
    // (demandForecastModel TRAIN_LOOKBACK_DAYS): orders 2-5 days old still drive
    // detection/forecasting even though they aren't listed here.
    const recentOrdersFrom = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

    const [areasData, productsData, ordersData, surgesData, recsData, demandData] = await Promise.all([
      getAreas(),
      getProducts(),
      getOrders({ from: recentOrdersFrom }),
      listSurges({ status: "open" }),
      listRecommendations(),
      getAreaDemand(),
    ]);

    const productsBySku = Object.fromEntries((productsData || []).map((p) => [p.sku, p]));
    productsBySkuRef.current = productsBySku;

    setAreas(areasData || []);
    setProducts(productsData || []);
    setOrders((ordersData || []).map((o) => normalizeOrder(o, productsBySku)));
    setSurgeAlerts(surgesData || []);
    setRecommendations(recsData || []);
    setAreaDemands(demandData || []);
  }, []);

  const { refresh } = usePolling(refreshAll, POLL_INTERVAL_MS);

  const addOrder = async (orderData) => {
    setIsLoading(true);
    setDetectError(null);
    try {
      const items = orderData.items.map((item) => {
        const product = productsBySkuRef.current[item.sku];
        return { sku: item.sku, qty: item.qty, category: product?.category };
      });

      const result = await createOrder({
        areaId: orderData.areaId,
        items,
        eventTags: orderData.eventTags,
      });

      await new Promise((resolve) => setTimeout(resolve, POST_ACTION_SETTLE_MS));
      await refresh();

      return { success: true, data: result, alertsPending: true };
    } finally {
      setIsLoading(false);
    }
  };

  // Simulate a store trading hard: the server generates varied baskets across a
  // window and runs detection once, so this is a single request regardless of
  // how many orders the burst contains.
  const simulateDemand = async ({ areaId, category, orders, durationMinutes, eventTags }) => {
    setIsLoading(true);
    setDetectError(null);
    try {
      const summary = await simulateBurst({ areaId, category, orders, durationMinutes, eventTags });
      await refresh();
      return summary;
    } finally {
      setIsLoading(false);
    }
  };

  const runManualDetection = async () => {
    setIsLoading(true);
    setDetectError(null);
    try {
      if (simulateInsufficientBaseline) {
        // Client-only demo of the §4.3 422 error contract — the real backend
        // simply skips categories without enough baseline history.
        const err = new Error("Not enough baseline history for this area/category");
        err.code = "INSUFFICIENT_BASELINE";
        throw err;
      }

      await runDetect({});
      await new Promise((resolve) => setTimeout(resolve, 500));
      await refresh();
    } catch (err) {
      setDetectError(err.code || "DETECTION_FAILED");
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const updateRecommendationStatus = async (id, status) => {
    const updated = await updateRecommendation(id, status);
    setRecommendations((prev) => prev.map((r) => (r._id === id ? updated : r)));
    await refresh(); // areas' capacity may have shifted server-side
  };

  const resetSimulationData = () => {
    setSurgeSensitivity("high");
    setAiEnabled(true);
    setSimulateInsufficientBaseline(false);
    setDetectError(null);
    refresh();
  };

  const login = async (email, password) => {
    setIsLoading(true);
    try {
      const { token, user } = await postLogin(email, password);
      localStorage.setItem("surgeops_token", token);
      setCurrentUser(user);
      localStorage.setItem("surgeops_user", JSON.stringify(user));
      await refreshAll();
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (email, password, outlets) => {
    setIsLoading(true);
    try {
      // Real, distinct identity first — every call below (getAreas, registerArea,
      // refreshAll) is account-scoped and needs the token in place beforehand.
      const { token, user } = await postRegister(email, password);
      localStorage.setItem("surgeops_token", token);
      setCurrentUser(user);
      localStorage.setItem("surgeops_user", JSON.stringify(user));

      if (outlets && outlets.length > 0) {
        const [existingAreas, catalogProducts] = await Promise.all([getAreas(), getProducts()]);
        const existingNames = new Set((existingAreas || []).map((a) => a.name));
        const categories = [...new Set((catalogProducts || []).map((p) => p.category))];

        for (const [idx, outlet] of outlets.entries()) {
          if (!outlet.name || existingNames.has(outlet.name)) continue;
          const maxUnits = parseInt(outlet.capacity, 10) || 15000;

          await registerArea({
            name: outlet.name,
            city: outlet.city || "Bengaluru",
            geo: buildOutletGeo(idx),
            capacity: { maxUnits, currentUnits: Math.round(maxUnits * 0.65), reorderBufferPct: 15 },
            categoryStock: buildDefaultCategoryStock(maxUnits, categories),
            config: { surgeSensitivity: outlet.sensitivity || "medium" },
          });
        }
      }

      await refreshAll();
    } finally {
      setIsLoading(false);
    }
  };

  // Post-login outlet registration — OAuth sign-ins (and anyone returning after
  // their first session) never go through AuthView's pre-login register form,
  // so this is the only way they can ever add a fulfillment center.
  const addOutlet = async (outlet) => {
    setIsLoading(true);
    try {
      const catalogProducts = await getProducts();
      const categories = [...new Set((catalogProducts || []).map((p) => p.category))];
      const maxUnits = parseInt(outlet.capacity, 10) || 15000;

      await registerArea({
        name: outlet.name,
        city: outlet.city || "Bengaluru",
        geo: buildOutletGeo(areas.length),
        capacity: { maxUnits, currentUnits: Math.round(maxUnits * 0.65), reorderBufferPct: 15 },
        categoryStock: buildDefaultCategoryStock(maxUnits, categories),
        config: { surgeSensitivity: outlet.sensitivity || "medium" },
      });

      await refresh();
    } finally {
      setIsLoading(false);
    }
  };

  // Manual restock (or drawdown) of one category at an outlet. The backend keeps
  // the outlet's overall capacity in step, so refreshing pulls both back updated.
  const adjustStock = async (areaId, category, deltaUnits) => {
    setIsLoading(true);
    try {
      const updated = await adjustAreaStock(areaId, category, deltaUnits);
      setAreas((prev) => prev.map((a) => (a._id === areaId ? updated : a)));
      await refresh();
      return updated;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    setCurrentUser(null);
    localStorage.removeItem("surgeops_user");
    localStorage.removeItem("surgeops_token");
    // Clear the previous account's data from memory — otherwise the next login
    // briefly renders the old account's areas/orders before its own fetch lands.
    setAreas([]);
    setOrders([]);
    setAreaDemands([]);
    setSurgeAlerts([]);
    setRecommendations([]);
  };

  return (
    <PlatformContext.Provider
      value={{
        currentUser,
        products,
        areas,
        orders,
        areaDemands,
        surgeAlerts,
        recommendations,
        surgeSensitivity,
        setSurgeSensitivity,
        bandThresholds: BAND_THRESHOLDS,
        aiEnabled,
        setAiEnabled,
        isLoading,
        detectError,
        addOrder,
        simulateDemand,
        addOutlet,
        adjustStock,
        runManualDetection,
        updateRecommendationStatus,
        simulateInsufficientBaseline,
        setSimulateInsufficientBaseline,
        resetSimulationData,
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
