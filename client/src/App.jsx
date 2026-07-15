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
    <div className="min-h-screen bg-[#fafbfc] text-slate-800 flex font-sans selection:bg-brand-blue/10 selection:text-brand-blue">
      {/* 1. Premium Sidebar Navigation (Left Nav) - Collapsible width */}
      <aside className={`${isSidebarOpen ? "w-64 flex" : "w-0 hidden"} bg-slate-50 text-slate-700 flex-col border-r border-slate-200 shrink-0 relative overflow-hidden transition-all duration-300`}>
        {/* Sidebar Brand Header */}
        <div className="p-6 border-b border-slate-100 flex items-center justify-between relative z-10">
          <div className="flex items-center gap-3">
            <div className="p-1.5 bg-brand-blue/10 rounded-xl text-brand-blue flex items-center justify-center">
              <img src="/logo.png" alt="SurgeOps" className="w-8 h-8 object-contain" />
            </div>
            <div>
              <h1 className="text-xs font-black text-slate-900 tracking-widest uppercase leading-none font-display">
                SurgeOps
              </h1>
              <span className="text-[9px] font-mono text-slate-400 font-bold tracking-wider mt-1 block">
                PREDICTIVE ENGINE
              </span>
            </div>
          </div>
          {/* Collapse toggle button */}
          <button 
            onClick={() => setIsSidebarOpen(false)}
            className="p-1.5 hover:bg-slate-150 rounded-lg text-slate-400 hover:text-slate-600 transition-all cursor-pointer hidden md:block"
            title="Collapse Sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sidebar Navigation Options */}
        <nav className="flex-1 p-4 space-y-1 relative z-10 overflow-y-auto">
          <span className="text-[10px] font-bold text-slate-400 font-mono tracking-wider uppercase block px-3 mb-2">
            Operations Center
          </span>

          {/* Dashboard Tab */}
          <button
            onClick={() => setActiveTab("dashboard")}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer group ${
              activeTab === "dashboard"
                ? "bg-brand-blue text-white shadow-sm border border-brand-blue"
                : "text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <LayoutDashboard className={`w-4 h-4 transition-transform duration-300 group-hover:scale-110 ${activeTab === "dashboard" ? "text-white" : "text-slate-400 group-hover:text-slate-600"}`} />
              <span>Operations Panel</span>
            </div>
          </button>

          {/* Outlets Tab */}
          <button
            onClick={() => setActiveTab("outlets")}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer group ${
              activeTab === "outlets"
                ? "bg-brand-blue text-white shadow-sm border border-brand-blue"
                : "text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Building2 className={`w-4 h-4 transition-transform duration-300 group-hover:scale-110 ${activeTab === "outlets" ? "text-white" : "text-slate-400 group-hover:text-slate-600"}`} />
              <span>Fulfillment Network</span>
            </div>
            <span className={`font-mono text-[9px] px-1.5 py-0.5 rounded-md font-bold transition-colors ${
              activeTab === "outlets" ? "bg-white/20 text-white" : "bg-slate-200/70 text-slate-600"
            }`}>
              {areas.length}
            </span>
          </button>

          {/* Orders Tab */}
          <button
            onClick={() => setActiveTab("orders")}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer group ${
              activeTab === "orders"
                ? "bg-brand-blue text-white shadow-sm border border-brand-blue"
                : "text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Receipt className={`w-4 h-4 transition-transform duration-300 group-hover:scale-110 ${activeTab === "orders" ? "text-white" : "text-slate-400 group-hover:text-slate-600"}`} />
              <span>Orders Ingestion</span>
            </div>
            <span className={`font-mono text-[9px] px-1.5 py-0.5 rounded-md font-bold transition-colors ${
              activeTab === "orders" ? "bg-white/20 text-white" : "bg-slate-200/70 text-slate-600"
            }`}>
              {orders.length}
            </span>
          </button>

          {/* Analytics Tab */}
          <button
            onClick={() => setActiveTab("analytics")}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer group ${
              activeTab === "analytics"
                ? "bg-brand-blue text-white shadow-sm border border-brand-blue"
                : "text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <BarChart3 className={`w-4 h-4 transition-transform duration-300 group-hover:scale-110 ${activeTab === "analytics" ? "text-white" : "text-slate-400 group-hover:text-slate-600"}`} />
              <span>Demand Analytics</span>
            </div>
          </button>

          <span className="text-[10px] font-bold text-slate-400 font-mono tracking-wider uppercase block px-3 pt-5 mb-2">
            Engine Intelligence
          </span>

          {/* Surge Grid Tab */}
          <button
            onClick={() => setActiveTab("surges")}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer group ${
              activeTab === "surges"
                ? "bg-brand-blue text-white shadow-sm border border-brand-blue"
                : "text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Flame className={`w-4 h-4 transition-transform duration-300 group-hover:scale-110 ${activeTab === "surges" ? "text-white" : "text-slate-400 group-hover:text-slate-600"}`} />
              <span>Live Surge Grid</span>
            </div>
            {activeAlertsCount > 0 && (
              <span className={`font-mono text-[9px] px-1.5 py-0.5 rounded-md font-bold border transition-colors ${
                activeTab === "surges" ? "bg-white/20 border-white/30 text-white" : "bg-rose-50 text-rose-600 border-rose-100"
              }`}>
                {activeAlertsCount}
              </span>
            )}
          </button>

          {/* Recommendations Tab */}
          <button
            onClick={() => setActiveTab("recommendations")}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer group ${
              activeTab === "recommendations"
                ? "bg-brand-blue text-white shadow-sm border border-brand-blue"
                : "text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Sparkles className={`w-4 h-4 transition-transform duration-300 group-hover:scale-110 ${activeTab === "recommendations" ? "text-white" : "text-slate-400 group-hover:text-slate-600"}`} />
              <span>Routing Proposals</span>
            </div>
            {pendingRecsCount > 0 && (
              <span className={`font-mono text-[9px] px-1.5 py-0.5 rounded-md font-bold border transition-colors ${
                activeTab === "recommendations" ? "bg-white/20 border-white/30 text-white" : "bg-brand-blue/5 text-brand-blue border-brand-blue/10"
              }`}>
                {pendingRecsCount}
              </span>
            )}
          </button>
        </nav>

        {/* Sidebar Footer Info */}
        <div className="p-4 border-t border-slate-100 text-[10px] space-y-2.5 font-mono text-slate-400 relative z-10">
          <div>
            <div className="text-slate-500 font-extrabold text-[9px] uppercase tracking-wider">Host Node</div>
            <div className="text-slate-400 truncate mt-0.5">ais-node-fulfillment-26</div>
          </div>
          <div className="flex items-center gap-2 text-emerald-700 font-bold bg-emerald-50 px-3 py-2 rounded-xl border border-emerald-200">
            <span className="relative flex h-2 w-2">
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span>ENGINE ACTIVE</span>
          </div>
        </div>
      </aside>

      {/* 2. Main Content Container */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Main Header Banner */}
        <header className="h-16 bg-white/80 backdrop-blur-md border-b border-slate-200/50 flex items-center justify-between px-6 z-20 shadow-xs">
          {/* Sidebar trigger + Clock + Refresh Component */}
          <div className="flex items-center gap-3">
            {/* Sidebar toggle button */}
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-brand-blue transition-colors border border-slate-200/60 cursor-pointer shadow-2xs flex items-center justify-center"
              title={isSidebarOpen ? "Collapse Sidebar" : "Expand Sidebar"}
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 mr-1 ml-1">
              <img src="/logo.png" alt="SurgeOps" className="w-5 h-5 object-contain" />
              <span className="text-lg font-black text-slate-900 tracking-tight font-display hidden sm:inline-block">SurgeOps</span>
            </div>
            
            {/* Clock telemetry display - Styled with coral/orange outlines as in presentation */}
            <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600 bg-white border border-brand-coral px-3.5 py-1.5 rounded-full shadow-2xs">
              <Clock className="w-3.5 h-3.5 text-brand-blue animate-pulse" />
              <span className="font-mono text-[10px] tracking-tight">{utcTime || "Loading telemetry clock..."}</span>
            </div>

            {/* Refresh Component with dynamic action & skeleton triggers */}
            <button
              onClick={async () => {
                try {
                  await runManualDetection();
                } catch (err) {
                  console.error("Refreshed with simulation bounds", err);
                }
              }}
              disabled={isLoading}
              className={`flex items-center gap-1.5 text-[11px] font-bold px-3.5 py-1.5 rounded-full border transition-all duration-300 shadow-2xs ${
                isLoading
                  ? "bg-brand-blue/5 border-brand-blue/30 text-brand-blue animate-pulse"
                  : "bg-white border-brand-blue/40 hover:bg-brand-blue/5 text-brand-blue cursor-pointer"
              }`}
              title="Sync & Re-run Demand Detection Sweep"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin text-brand-blue" : "text-brand-blue"}`} />
              <span className="font-mono text-[9px] tracking-widest font-extrabold">{isLoading ? "SWEEPING..." : "SYNC CORE"}</span>
            </button>
          </div>

          {/* User Email & Notifications Profile */}
          <div className="flex items-center gap-4">
            {/* Mobile Nav Tabs fallback */}
            <div className="flex md:hidden items-center gap-1">
              <select
                value={activeTab}
                onChange={(e) => setActiveTab(e.target.value)}
                className="bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 rounded-lg px-2 py-1 outline-none capitalize cursor-pointer focus:border-brand-blue"
              >
                <option value="dashboard">Operations Panel</option>
                <option value="outlets">Fulfillment Network</option>
                <option value="orders">Orders Ingestion</option>
                <option value="analytics">Demand Analytics</option>
                <option value="surges">Live Surge Grid</option>
                <option value="recommendations">Routing Proposals</option>
              </select>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2.5 bg-white border border-brand-coral/60 px-3.5 py-1.5 rounded-full shadow-2xs">
                <div className="w-6 h-6 rounded-full bg-brand-blue text-white flex items-center justify-center font-bold text-[10px] font-sans tracking-tight shadow-xs uppercase overflow-hidden">
                  {currentUser?.avatarUrl ? (
                    <img src={currentUser.avatarUrl} alt={currentUser.name || currentUser.email} className="w-full h-full object-cover" />
                  ) : (
                    (currentUser?.name || currentUser?.email || "OP").substring(0, 2)
                  )}
                </div>
                <div className="text-left hidden sm:block">
                  <span className="text-[8px] font-black text-brand-blue font-sans block uppercase leading-none tracking-widest">
                    {currentUser?.provider && currentUser.provider !== "email"
                      ? `Signed in via ${currentUser.provider}`
                      : "Systems Director"}
                  </span>
                  <span className="text-[11px] font-extrabold text-slate-800 block mt-0.5 font-sans">
                    {currentUser?.name || currentUser?.email}
                  </span>
                </div>
              </div>
              <button
                onClick={logout}
                className="p-1.5 hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200/60 hover:border-rose-200/50 rounded-full transition-all cursor-pointer shadow-2xs flex items-center justify-center"
                title="Log Out of System"
              >
                <LogOut className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Content Panel Area */}
        <main className="flex-1 overflow-y-auto p-6 md:p-8 space-y-6">
          {activeTab === "dashboard" && <DashboardView setActiveTab={setActiveTab} />}
          {activeTab === "outlets" && <OutletsView />}
          {activeTab === "orders" && <OrdersView />}
          {activeTab === "analytics" && <AnalyticsView />}
          {activeTab === "surges" && <SurgeDetectionView />}
          {activeTab === "recommendations" && <RecommendationsView />}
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
