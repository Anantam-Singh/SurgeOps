/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { PlatformProvider, usePlatform } from "./context/PlatformContext";
import { DashboardView } from "./features/dashboard/DashboardView";
import { OrdersView } from "./features/orders/OrdersView";
import { AnalyticsView } from "./features/analytics/AnalyticsView";
import { SurgeDetectionView } from "./features/surges/SurgeDetectionView";
import { RecommendationsView } from "./features/recommendations/RecommendationsView";
import { OutletsView } from "./features/outlets/OutletsView";
import { AuthView } from "./features/auth/AuthView";
import {
  LayoutDashboard,
  Receipt,
  BarChart3,
  Flame,
  Sparkles,
  Clock,
  RefreshCw,
  Menu,
  X,
  LogOut,
  Building2
} from "lucide-react";

/**
 * One sidebar navigation entry. Extracted so the six items share a single
 * styling definition instead of repeating the same class string per button.
 */
function NavItem({ icon: Icon, label, tab, activeTab, setActiveTab, count, tone = "neutral" }) {
  const isActive = activeTab === tab;
  // Counts stay quiet unless they carry urgency — only open alerts get colour.
  const countTone = tone === "alert" ? "text-rose-600" : "text-slate-500";

  return (
    <button
      onClick={() => setActiveTab(tab)}
      aria-current={isActive ? "page" : undefined}
      className={`rail-item ${isActive ? "rail-item-active" : ""}`}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-accent" : "text-slate-500"}`} strokeWidth={1.75} />
        <span className="truncate">{label}</span>
      </span>
      {count > 0 && (
        <span className={`num text-[11px] shrink-0 ${countTone}`}>{count}</span>
      )}
    </button>
  );
}

function AppContent() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [utcTime, setUtcTime] = useState("");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const {
    currentUser,
    logout,
    areas,
    orders,
    surgeAlerts,
    recommendations,
    resetSimulationData,
    isLoading,
    runManualDetection
  } = usePlatform();

  // Keep a ticking UTC clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setUtcTime(now.toUTCString().replace("GMT", "UTC"));
    };
    updateTime();
    const id = setInterval(updateTime, 1000);
    return () => clearInterval(id);
  }, []);

  if (!currentUser) {
    return <AuthView />;
  }

  // Compute stats for sidebar badges
  const pendingRecsCount = recommendations.filter(r => r.status === "suggested").length;
  const activeAlertsCount = surgeAlerts.length;

  return (
    <div className="min-h-screen bg-canvas text-slate-800 flex font-sans selection:bg-accent/10 selection:text-accent">
      {/* Navigation rail. Hidden below md: on small screens the header's
          select-based nav takes over, since a fixed rail crushed the main
          column and forced horizontal page scroll. */}
      <aside
        className={`${
          isSidebarOpen ? "hidden md:flex w-64" : "hidden w-0"
        } bg-white border-r border-hairline flex-col shrink-0 overflow-hidden transition-all duration-300`}
      >
        {/* Rail brand header */}
        <div className="h-16 px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/logo.png" alt="" className="w-7 h-7 object-contain shrink-0" />
            <h1 className="text-[15px] font-semibold text-slate-900 tracking-tight truncate">
              SurgeOps
            </h1>
          </div>
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer hidden md:block shrink-0"
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Rail navigation */}
        <nav className="flex-1 px-3 pb-3 space-y-0.5 overflow-y-auto">
          <span className="rail-section !mt-1">Operations</span>

          <NavItem icon={LayoutDashboard} label="Operations Panel" tab="dashboard" activeTab={activeTab} setActiveTab={setActiveTab} />
          <NavItem icon={Building2} label="Fulfillment Network" tab="outlets" activeTab={activeTab} setActiveTab={setActiveTab} count={areas.length} />
          <NavItem icon={Receipt} label="Orders Ingestion" tab="orders" activeTab={activeTab} setActiveTab={setActiveTab} count={orders.length} />
          <NavItem icon={BarChart3} label="Demand Analytics" tab="analytics" activeTab={activeTab} setActiveTab={setActiveTab} />

          <span className="rail-section">Engine intelligence</span>

          <NavItem icon={Flame} label="Live Surge Grid" tab="surges" activeTab={activeTab} setActiveTab={setActiveTab} count={activeAlertsCount} tone="alert" />
          <NavItem icon={Sparkles} label="Routing Proposals" tab="recommendations" activeTab={activeTab} setActiveTab={setActiveTab} count={pendingRecsCount} tone="accent" />
        </nav>

        {/* Rail footer — engine status only (the former "Host Node" readout was
            fabricated telemetry). */}
        <div className="p-3 border-t border-hairline">
          <div className="flex items-center gap-2 px-2.5 py-1.5 text-[12px] text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
            <span>Engine active</span>
          </div>
        </div>
      </aside>

      {/* 2. Main Content Container */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Main Header Banner */}
        <header className="h-16 bg-white border-b border-hairline flex items-center justify-between gap-4 px-5 md:px-6 z-20 shrink-0">
          {/* Sidebar trigger + Clock + Refresh Component */}
          <div className="flex items-center gap-3">
            {/* Sidebar toggle button */}
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="icon-btn hidden md:inline-flex"
              title={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              aria-label={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Wordmark only when the sidebar (which already carries it) is hidden */}
            {!isSidebarOpen && (
              <div className="flex items-center gap-2">
                <img src="/logo.png" alt="" className="w-5 h-5 object-contain" />
                <span className="text-[15px] font-bold text-slate-900 tracking-tight hidden sm:inline-block">
                  SurgeOps
                </span>
              </div>
            )}
            
            {/* Clock telemetry — neutral chrome; it isn't interactive, so it
                carries no accent colour (see DESIGN.md: blue means actionable). */}
            <div className="hidden lg:flex items-center gap-2 text-slate-500 px-2">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="num text-[11px]">{utcTime || "—"}</span>
            </div>

            {/* Re-run detection sweep */}
            <button
              onClick={async () => {
                try {
                  await runManualDetection();
                } catch (err) {
                  console.error("Refreshed with simulation bounds", err);
                }
              }}
              disabled={isLoading}
              className="btn btn-ghost btn-sm"
              title="Sync & re-run demand detection sweep"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
              <span>{isLoading ? "Sweeping…" : "Sync"}</span>
            </button>
          </div>

          {/* User Email & Notifications Profile */}
          <div className="flex items-center gap-4">
            {/* Mobile Nav Tabs fallback */}
            <div className="flex md:hidden items-center gap-1">
              <select
                value={activeTab}
                onChange={(e) => setActiveTab(e.target.value)}
                className="select-pill max-w-[160px]" aria-label="Switch view"
              >
                <option value="dashboard">Operations Panel</option>
                <option value="outlets">Fulfillment Network</option>
                <option value="orders">Orders Ingestion</option>
                <option value="analytics">Demand Analytics</option>
                <option value="surges">Live Surge Grid</option>
                <option value="recommendations">Routing Proposals</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2.5 pl-1 pr-2 py-1">
                <div className="w-8 h-8 rounded-full bg-accent text-white flex items-center justify-center font-semibold text-[11px] uppercase overflow-hidden shrink-0">
                  {currentUser?.avatarUrl ? (
                    <img src={currentUser.avatarUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    (currentUser?.name || currentUser?.email || "OP").substring(0, 2)
                  )}
                </div>
                <div className="text-left hidden sm:block leading-tight">
                  <span className="text-[13px] font-semibold text-slate-900 block truncate max-w-[160px]">
                    {currentUser?.name || currentUser?.email}
                  </span>
                  <span className="text-[11px] text-slate-500 block capitalize">
                    {currentUser?.provider && currentUser.provider !== "email"
                      ? `via ${currentUser.provider}`
                      : "Operator"}
                  </span>
                </div>
              </div>
              <button
                onClick={logout}
                className="icon-btn hover:text-rose-600 hover:border-rose-200"
                title="Log out"
                aria-label="Log out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Content Panel Area */}
        <main className="flex-1 overflow-y-auto px-5 md:px-8 py-6 md:py-8">
          <div className="mx-auto w-full max-w-[1400px] space-y-8">
          {activeTab === "dashboard" && <DashboardView setActiveTab={setActiveTab} />}
          {activeTab === "outlets" && <OutletsView />}
          {activeTab === "orders" && <OrdersView />}
          {activeTab === "analytics" && <AnalyticsView />}
          {activeTab === "surges" && <SurgeDetectionView />}
          {activeTab === "recommendations" && <RecommendationsView />}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <PlatformProvider>
      <AppContent />
    </PlatformProvider>
  );
}
