import React, { useMemo } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { ControlPanel } from "./ControlPanel";
import { SurgeGrid } from "./SurgeGrid";
import { AlertList } from "./AlertList";
import { DailyForecast } from "./DailyForecast";
import { InventorySource } from "./InventorySource";
import { TransferList } from "./TransferList";
import { ShoppingCart, Activity, AlertTriangle, Brain, ArrowRightLeft, ChevronRight } from "lucide-react";

const PIPELINE = [
  { icon: ShoppingCart, title: "Orders", text: "Stores receive orders" },
  { icon: Brain, title: "Surge model", text: "Tells a real surge from a busy hour" },
  { icon: AlertTriangle, title: "Surge alert", text: "Raised once the model is sure enough" },
  { icon: Activity, title: "Next 24 hours", text: "Works out which shelves will run empty" },
  { icon: ArrowRightLeft, title: "Transfer", text: "Picks the store that can best spare the stock" },
];

/** The whole app: one screen showing the surge-detection pipeline end to end. */
export const SurgeDetectionView = () => {
  const { areas, areaDemands, products, surgeAlerts, recommendations, mlStatus } = usePlatform();

  // Categories come from live demand rows, falling back to the product catalog.
  const categories = useMemo(() => {
    const fromDemand = [...new Set(areaDemands.map((d) => d.category))];
    return fromDemand.length ? fromDemand : [...new Set(products.map((p) => p.category))];
  }, [areaDemands, products]);

  const stats = [
    { label: "Stores monitored", value: areas.length },
    { label: "Open surge alerts", value: surgeAlerts.length, alert: surgeAlerts.length > 0 },
    { label: "Shelves running short", value: recommendations.filter((r) => r.status === "suggested").length },
    { label: "ML model", value: mlStatus?.trained ? "Trained" : "Not trained" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="page-title">Surge detection</h2>
        <p className="page-sub">Live view of what the backend engine is detecting and recommending.</p>
      </div>

      {/* How it works */}
      <ol className="card card-p grid grid-cols-1 sm:grid-cols-5 gap-3">
        {PIPELINE.map(({ icon: Icon, title, text }, i) => (
          <li key={title} className="flex items-start gap-2.5 relative">
            <span className="w-7 h-7 shrink-0 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
              <Icon className="w-3.5 h-3.5" />
            </span>
            <span className="min-w-0">
              <span className="text-[13px] font-semibold text-slate-900 block">{title}</span>
              <span className="text-[12px] text-slate-500 leading-snug block">{text}</span>
            </span>
            {i < PIPELINE.length - 1 && (
              <ChevronRight className="hidden sm:block w-4 h-4 text-slate-300 absolute -right-2 top-1.5" aria-hidden="true" />
            )}
          </li>
        ))}
      </ol>

      <InventorySource />

      {/* Headline numbers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => (
          <div key={s.label} className="card px-5 py-4">
            <span className="label-faint block">{s.label}</span>
            <span
              className={`${typeof s.value === "number" ? "num text-2xl" : "text-xl"} font-semibold mt-1 block ${
                s.alert ? "text-rose-600" : "text-slate-900"
              }`}
            >
              {s.value}
            </span>
          </div>
        ))}
      </div>

      <ControlPanel categories={categories} />

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <div className="xl:col-span-3">
          <SurgeGrid categories={categories} />
        </div>
        <div className="xl:col-span-2">
          <AlertList />
        </div>
      </div>

      <DailyForecast categories={categories} />

      <TransferList />
    </div>
  );
};

export default SurgeDetectionView;
