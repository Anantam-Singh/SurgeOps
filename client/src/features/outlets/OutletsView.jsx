import React, { useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { Building2, Plus, X, MapPin, Gauge, Boxes, Minus, AlertTriangle } from "lucide-react";

const SENSITIVITY_STYLES = {
  high: "badge-crit",
  medium: "badge-warn",
  low: "badge-ok",
};

// Union of the catalog's categories and whatever the outlet already stocks, so a
// category with no stock yet still shows up as something you can restock.
function outletCategories(area, products) {
  const catalog = (products || []).map((p) => p.category);
  const stocked = Object.keys(area.categoryStock || {});
  return [...new Set([...catalog, ...stocked])].sort();
}

function stockFor(area, category) {
  const entry = area.categoryStock?.[category];
  return { currentUnits: entry?.currentUnits ?? 0, maxUnits: entry?.maxUnits ?? 0 };
}

// Stock is tracked per category, but operators think in product terms — label
// each line by the product(s) in that category (e.g. "Cola 500ml, Orange Juice
// 1L") rather than the raw "beverages" slug. Falls back to the category name.
function productLabel(category, products) {
  const names = (products || []).filter((p) => p.category === category).map((p) => p.name);
  if (names.length === 0) return category.charAt(0).toUpperCase() + category.slice(1);
  return names.join(", ");
}

// Below the reorder buffer = the same "low" state that drives surge deficits, so
// the operator can see which categories a surge would flag before it fires.
function isLow(area, category) {
  const { currentUnits, maxUnits } = stockFor(area, category);
  if (maxUnits <= 0) return true;
  const bufferPct = area.capacity?.reorderBufferPct ?? 15;
  return currentUnits < maxUnits * (bufferPct / 100);
}

function CategoryStockRow({ area, category, products }) {
  const { currentUnits, maxUnits } = stockFor(area, category);
  const pct = maxUnits > 0 ? Math.round((currentUnits / maxUnits) * 100) : 0;
  const low = isLow(area, category);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-[12px]">
        <span className="flex items-center gap-1.5 text-slate-600 truncate" title={category}>
          <span className="truncate">{productLabel(category, products)}</span>
          {low && (
            <span className="inline-flex items-center gap-0.5 text-rose-600 shrink-0" title="Below reorder buffer">
              <AlertTriangle className="w-3 h-3" />
            </span>
          )}
        </span>
        <span className={`num shrink-0 ${low ? "text-rose-600 font-medium" : "text-slate-500"}`}>
          {currentUnits.toLocaleString()} / {maxUnits.toLocaleString()}
        </span>
      </div>
      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${low ? "bg-rose-500" : "bg-emerald-500"}`}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
    </div>
  );
}

export const OutletsView = () => {
  const { areas, products, addOutlet, adjustStock, isLoading } = usePlatform();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [capacity, setCapacity] = useState(15000);
  const [sensitivity, setSensitivity] = useState("medium");
  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState("");

  // Manage-stock modal: which outlet is open, per-category input amounts, and
  // which (outlet+category) request is in flight.
  const [stockOutletId, setStockOutletId] = useState(null);
  const [stockInputs, setStockInputs] = useState({});
  const [busyKey, setBusyKey] = useState(null);

  const stockOutlet = areas.find((a) => a._id === stockOutletId) || null;

  const resetForm = () => {
    setName("");
    setCity("Bengaluru");
    setCapacity(15000);
    setSensitivity("medium");
  };

  const flashToast = (msg) => {
    setToastMsg(msg);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 4000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    await addOutlet({ name: name.trim(), city, capacity, sensitivity });
    setIsModalOpen(false);
    resetForm();
    flashToast("Outlet added to your network");
  };

  const openStock = (area) => {
    setStockOutletId(area._id);
    // Default each category's input to a round restock amount.
    setStockInputs(Object.fromEntries(outletCategories(area, products).map((c) => [c, 100])));
  };

  const applyStock = async (category, sign) => {
    const amount = Math.max(1, parseInt(stockInputs[category], 10) || 0);
    const key = `${stockOutletId}:${category}`;
    setBusyKey(key);
    try {
      await adjustStock(stockOutletId, category, sign * amount);
      flashToast(`${sign > 0 ? "Added" : "Removed"} ${amount} units of ${category}`);
    } catch (err) {
      flashToast(err.message || "Stock update failed");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast */}
      {showToast && (
        <div
          role="status"
          className="fixed top-5 right-5 z-50 bg-slate-900 text-white rounded-xl px-4 py-3 shadow-lg flex items-center gap-2.5 animate-in fade-in slide-in-from-top-2"
        >
          <Boxes className="w-4 h-4 shrink-0" />
          <span className="text-[13px] font-medium">{toastMsg}</span>
        </div>
      )}

      {/* View Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="page-title">Fulfillment Network</h2>
          <p className="page-sub">
            Your dark store outlets and their live per-category stock. Accepted transfers and manual restocks
            update these figures automatically.
          </p>
        </div>
        <button onClick={() => setIsModalOpen(true)} className="btn btn-primary shrink-0">
          <Plus className="w-4 h-4" />
          Add outlet
        </button>
      </div>

      {/* Outlet Grid */}
      {areas.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {areas.map((area) => {
            const pct = area.capacity?.maxUnits
              ? Math.round((area.capacity.currentUnits / area.capacity.maxUnits) * 100)
              : 0;
            const sensitivity = area.config?.surgeSensitivity || "medium";
            const categories = outletCategories(area, products);

            return (
              <div key={area._id} className="card card-p flex flex-col">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-slate-900 truncate">{area.name}</h3>
                    <div className="flex items-center gap-1 text-[12px] text-slate-500 mt-0.5">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {area.city}
                    </div>
                  </div>
                  <span className={`badge shrink-0 ${SENSITIVITY_STYLES[sensitivity]}`}>{sensitivity}</span>
                </div>

                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-[12px]">
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <Gauge className="w-3.5 h-3.5 text-slate-500" />
                      Total capacity
                    </span>
                    <span className="num text-slate-500">
                      {(area.capacity?.currentUnits ?? 0).toLocaleString()} / {(area.capacity?.maxUnits ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-accent rounded-full transition-all"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>

                {/* Per-category stock */}
                <div className="mt-5 pt-4 border-t border-slate-100 space-y-3 flex-1">
                  <div className="label-faint">Stock by product</div>
                  {categories.length > 0 ? (
                    categories.map((category) => (
                      <CategoryStockRow key={category} area={area} category={category} products={products} />
                    ))
                  ) : (
                    <div className="text-[12px] text-slate-500">No categories tracked yet.</div>
                  )}
                </div>

                <button onClick={() => openStock(area)} className="btn btn-ghost w-full mt-5">
                  <Boxes className="w-4 h-4" />
                  Manage stock
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card p-12 text-center max-w-xl mx-auto">
          <Building2 className="w-9 h-9 text-slate-300 mx-auto" />
          <h4 className="text-[15px] font-semibold text-slate-900 mt-3">No outlets yet</h4>
          <p className="text-[13px] text-slate-500 leading-relaxed mt-1.5 max-w-sm mx-auto">
            Add your first fulfillment center to start ingesting orders and running surge detection.
          </p>
          <button onClick={() => setIsModalOpen(true)} className="btn btn-primary mt-5">
            <Plus className="w-4 h-4" />
            Add outlet
          </button>
        </div>
      )}

      {/* Manage Stock Modal */}
      {stockOutlet && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold text-slate-900">Manage stock</h3>
                <p className="text-[12px] text-slate-500 mt-0.5">
                  {stockOutlet.name} · {stockOutlet.city}
                </p>
              </div>
              <button onClick={() => setStockOutletId(null)} className="icon-btn border-transparent" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              {outletCategories(stockOutlet, products).map((category) => {
                const { currentUnits, maxUnits } = stockFor(stockOutlet, category);
                const key = `${stockOutlet._id}:${category}`;
                const busy = busyKey === key;
                const low = isLow(stockOutlet, category);
                return (
                  <div key={category} className="border border-slate-200/70 rounded-xl p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-[13px] font-semibold text-slate-900 block" title={category}>
                          {productLabel(category, products)}
                        </span>
                        {low && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-rose-600 mt-0.5">
                            <AlertTriangle className="w-3 h-3" /> below reorder buffer
                          </span>
                        )}
                      </div>
                      <span className="num text-[12px] text-slate-500 shrink-0">
                        {currentUnits.toLocaleString()} / {maxUnits.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="sr-only" htmlFor={`qty-${category}`}>
                        Units to add or remove for {category}
                      </label>
                      <input
                        id={`qty-${category}`}
                        type="number"
                        min="1"
                        value={stockInputs[category] ?? 100}
                        onChange={(e) => setStockInputs((prev) => ({ ...prev, [category]: e.target.value }))}
                        className="input num w-24 py-2"
                      />
                      <button
                        onClick={() => applyStock(category, 1)}
                        disabled={busy}
                        className="btn btn-sm bg-accent text-white hover:bg-accent/90"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add
                      </button>
                      <button
                        onClick={() => applyStock(category, -1)}
                        disabled={busy || currentUnits <= 0}
                        className="btn btn-ghost btn-sm"
                      >
                        <Minus className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-5 py-4 border-t border-slate-100 flex justify-end">
              <button onClick={() => setStockOutletId(null)} className="btn btn-primary">
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Outlet Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <h3 className="text-[15px] font-semibold text-slate-900">Add fulfillment outlet</h3>
              <button onClick={() => setIsModalOpen(false)} className="icon-btn border-transparent" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="outlet-name" className="label block">Outlet name</label>
                <input
                  id="outlet-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Whitefield Hub"
                  className="input"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="outlet-city" className="label block">City</label>
                <input
                  id="outlet-city"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="outlet-cap" className="label block">Max capacity</label>
                  <input
                    id="outlet-cap"
                    type="number"
                    required
                    min="1000"
                    max="100000"
                    value={capacity}
                    onChange={(e) => setCapacity(parseInt(e.target.value, 10) || 15000)}
                    className="input num"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="outlet-sens" className="label block">Sensitivity</label>
                  <select
                    id="outlet-sens"
                    value={sensitivity}
                    onChange={(e) => setSensitivity(e.target.value)}
                    className="input cursor-pointer"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
                <button type="button" onClick={() => setIsModalOpen(false)} className="btn btn-ghost">
                  Cancel
                </button>
                <button type="submit" disabled={isLoading} className="btn btn-primary">
                  {isLoading ? "Adding…" : "Add outlet"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
export default OutletsView;
