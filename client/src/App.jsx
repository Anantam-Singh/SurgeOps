import React from "react";
import { PlatformProvider, usePlatform } from "./context/PlatformContext";
import { SurgeDetectionView } from "./features/surges/SurgeDetectionView";
import { AuthView } from "./features/auth/AuthView";
import { LogOut, RefreshCw } from "lucide-react";
import { timeAgo } from "./lib/format";

function AppContent() {
  const { currentUser, logout, refresh, lastUpdated, refreshError } = usePlatform();

  if (!currentUser) return <AuthView />;

  return (
    <div className="min-h-screen bg-canvas text-slate-800 font-sans">
      <header className="h-14 bg-white border-b border-hairline sticky top-0 z-20">
        <div className="mx-auto max-w-[1280px] h-full px-5 md:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="" className="w-6 h-6 object-contain" />
            <span className="text-[15px] font-semibold text-slate-900 tracking-tight">SurgeOps</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-[12px] text-slate-500">
              {refreshError ? (
                <span className="text-rose-600">Can't reach the backend</span>
              ) : (
                <>Updated {timeAgo(lastUpdated)} · auto-refreshes every 20 s</>
              )}
            </span>
            <button onClick={refresh} className="icon-btn" title="Refresh now" aria-label="Refresh now">
              <RefreshCw className="w-4 h-4" />
            </button>
            <span className="hidden md:inline text-[13px] font-medium text-slate-700 truncate max-w-[200px]">
              {currentUser.name || currentUser.email}
            </span>
            <button onClick={logout} className="icon-btn" title="Log out" aria-label="Log out">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-5 md:px-8 py-6 md:py-8">
        <SurgeDetectionView />
      </main>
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
