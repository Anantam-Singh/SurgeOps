import React from "react";
import { Boxes } from "lucide-react";
import { usePlatform } from "../../context/PlatformContext";
import { timeAgo } from "../../lib/format";

const STALE_MS = 2 * 60 * 1000; // Inventory sends stock levels at least every 30 s

/** Shown when this account's stores are fed by the Inventory app. */
export const InventorySource = () => {
  const { inventoryStatus } = usePlatform();
  if (!inventoryStatus?.linkedStores) return null;

  const { linkedStores, ordersReceived, lastStockSyncAt, lastOrderAt } = inventoryStatus;
  const live = lastStockSyncAt && Date.now() - new Date(lastStockSyncAt).getTime() < STALE_MS;

  return (
    <section className="card px-5 py-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-slate-600">
      <span className="flex items-center gap-2 font-semibold text-slate-900">
        <Boxes className="w-4 h-4 text-accent" aria-hidden="true" /> Inventory app
        <span className={`badge ${live ? "badge-ok" : "badge-warn"}`}>{live ? "Connected" : "Not responding"}</span>
      </span>
      <span><span className="num font-medium text-slate-900">{linkedStores}</span> stores linked</span>
      <span><span className="num font-medium text-slate-900">{ordersReceived}</span> shop orders received</span>
      <span>Stock updated {lastStockSyncAt ? timeAgo(lastStockSyncAt) : "never since restart"}</span>
      {lastOrderAt && <span>Last order {timeAgo(lastOrderAt)}</span>}
    </section>
  );
};

export default InventorySource;
