import React, { useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { Building2, Plus, X, MapPin, Gauge } from "lucide-react";

const SENSITIVITY_STYLES = {
  high: "bg-rose-50 text-rose-700 border-rose-100",
  medium: "bg-amber-50 text-amber-700 border-amber-100",
  low: "bg-emerald-50 text-emerald-700 border-emerald-100",
};

export const OutletsView = () => {
  const { areas, addOutlet, isLoading } = usePlatform();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [capacity, setCapacity] = useState(15000);
  const [sensitivity, setSensitivity] = useState("medium");
  const [showToast, setShowToast] = useState(false);

  const resetForm = () => {
    setName("");
    setCity("Bengaluru");
    setCapacity(15000);
    setSensitivity("medium");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;

    await addOutlet({ name: name.trim(), city, capacity, sensitivity });

    setIsModalOpen(false);
    resetForm();
    setShowToast(true);
    setTimeout(() => setShowToast(false), 4000);
  };

  return (
    <div className="space-y-6">
      {/* Toast */}
      {showToast && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 border border-slate-800 text-white rounded-3xl px-6 py-4 shadow-xl flex items-center gap-3 animate-in fade-in slide-in-from-top-4">
          <div className="p-1.5 rounded-full bg-brand-blue text-white">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold">Outlet added to your network</div>
            <div className="text-[10px] text-slate-400 font-mono">Backfill baseline history before expecting surge detection to fire.</div>
          </div>
        </div>
      )}

      {/* View Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-display tracking-tight flex items-center gap-2">
            Fulfillment Network
          </h2>
          <p className="text-xs text-slate-500 font-sans mt-0.5">
            Your dark store outlets — every account manages its own network, never shared with other accounts.
          </p>
        </div>
        <button
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-bold rounded-full shadow-lg shadow-brand-blue/15 cursor-pointer transition-all"
        >
          <Plus className="w-4 h-4" />
          Add Outlet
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

            return (
              <div
                key={area._id}
                className="bg-white border border-slate-200/60 rounded-3xl p-6 shadow-xs hover:shadow-md hover:border-brand-blue/20 transition-all"
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="p-2.5 bg-brand-blue/10 rounded-xl text-brand-blue">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <span
                    className={`text-[9px] font-black font-mono px-2.5 py-1 rounded-full border uppercase tracking-wider ${SENSITIVITY_STYLES[sensitivity]}`}
                  >
                    {sensitivity} sensitivity
                  </span>
                </div>

                <h3 className="text-sm font-extrabold text-slate-900 font-display">{area.name}</h3>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-medium mt-1">
                  <MapPin className="w-3 h-3" />
                  {area.city}
                </div>

                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono font-bold text-slate-500 uppercase tracking-wide">
                    <span className="flex items-center gap-1">
                      <Gauge className="w-3 h-3" />
                      Capacity
                    </span>
                    <span>
                      {(area.capacity?.currentUnits ?? 0).toLocaleString()} / {(area.capacity?.maxUnits ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-blue rounded-full transition-all"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-[2rem] p-12 text-center text-slate-400 font-sans max-w-xl mx-auto space-y-3 shadow-sm">
          <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
          <h4 className="text-sm font-bold text-slate-800">No Outlets Yet</h4>
          <p className="text-xs text-slate-500 leading-relaxed font-medium">
            Add your first fulfillment center to start ingesting orders and running surge detection.
          </p>
        </div>
      )}

      {/* Add Outlet Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-brand-blue" />
                <h3 className="text-base font-bold text-slate-800 font-display">Add Fulfillment Outlet</h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wide block">Outlet Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Whitefield Hub"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-700 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wide block">City</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-700 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wide block">Max Capacity</label>
                  <input
                    type="number"
                    required
                    min="1000"
                    max="100000"
                    value={capacity}
                    onChange={(e) => setCapacity(parseInt(e.target.value, 10) || 15000)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-mono font-bold text-slate-700 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wide block">Sensitivity</label>
                  <select
                    value={sensitivity}
                    onChange={(e) => setSensitivity(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-brand-blue/20 cursor-pointer capitalize"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 border border-slate-200 text-slate-500 hover:bg-slate-50 text-xs font-bold rounded-xl transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 py-2.5 bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-bold rounded-xl shadow-lg shadow-brand-blue/15 flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? "Adding..." : "Add Outlet"}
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
