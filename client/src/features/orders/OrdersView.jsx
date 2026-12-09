import React, { useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { DataTable } from "../../components/DataTable";
import { FilterBar } from "../../components/FilterBar";
import { Plus, X, ListPlus, Send, Check, Flame } from "lucide-react";

// Preset trading intensities. Each sets both the order count and the window
// they arrive over, so "Rush hour" reads as genuinely busier, not just longer.
const INTENSITY_PRESETS = [
  { label: "Steady", orders: 20, minutes: 30 },
  { label: "Busy", orders: 45, minutes: 20 },
  { label: "Rush hour", orders: 80, minutes: 15 },
  { label: "Extreme", orders: 160, minutes: 10 },
];

export const OrdersView = () => {
  const {
    products,
    areas,
    orders,
    addOrder,
    simulateDemand,
    isLoading
  } = usePlatform();

  // --- Filter states ---
  const [selectedArea, setSelectedArea] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedTag, setSelectedTag] = useState("");

  // --- Modal state ---
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalAreaId, setModalAreaId] = useState("");
  const [modalItems, setModalItems] = useState([]);
  const [modalTags, setModalTags] = useState(["cricket-match"]);
  const [tagInput, setTagInput] = useState("");
  const [showToast, setShowToast] = useState(null);

  // Modal has two jobs: place one real order, or simulate a store trading hard.
  const [modalMode, setModalMode] = useState("burst"); // "single" | "burst"
  const [simCategory, setSimCategory] = useState("");
  const [simOrders, setSimOrders] = useState(80);
  const [simMinutes, setSimMinutes] = useState(15);
  const [simIncludeBaseline, setSimIncludeBaseline] = useState(true);
  const [simError, setSimError] = useState("");

  // --- Unique filter listings ---
  const categories = Array.from(new Set(products.map((p) => p.category)));
  const tags = Array.from(new Set(products.flatMap((p) => p.tags).concat(["cricket-match", "party", "monsoon"])));

  // --- Filter Logic ---
  const filteredOrders = orders.filter((order) => {
    if (selectedArea && order.areaId !== selectedArea) return false;
    if (selectedCategory) {
      const hasCat = order.items.some((item) => item.category === selectedCategory);
      if (!hasCat) return false;
    }
    if (selectedTag) {
      const hasTag = order.eventTags.includes(selectedTag);
      if (!hasTag) return false;
    }
    return true;
  });

  // --- DataTable columns mapping ---
  const columns = [
    {
      header: "Order #",
      accessor: (o) => (
        <span className="num text-[12px] text-slate-500" title={o._id}>
          {o._id.slice(-8)}
        </span>
      ),
      sortKey: "_id"
    },
    {
      header: "Area",
      accessor: (o) => {
        const area = areas.find((a) => a._id === o.areaId);
        return <span className="text-[13px] font-semibold text-slate-900">{area?.name || o.areaId}</span>;
      },
      sortKey: "areaId"
    },
    {
      header: "Items",
      accessor: (o) => (
        <div className="max-w-xs space-y-0.5">
          {o.items.map((item, i) => (
            <div key={i} className="text-[13px] text-slate-600">
              <span className="num">{item.qty}</span> × {item.name}
            </div>
          ))}
          <span className="text-[11px] text-slate-500">
            {o.items.reduce((acc, item) => acc + item.qty, 0)} units total
          </span>
        </div>
      )
    },
    {
      header: "Total",
      accessor: (o) => (
        <span className="num text-[13px] font-medium text-slate-900">
          ₹{o.total.toLocaleString()}
        </span>
      ),
      sortKey: "total"
    },
    {
      header: "Event Tags",
      accessor: (o) => (
        <div className="flex flex-wrap gap-1">
          {o.eventTags.map((tag, i) => (
            <span
              key={i}
              className="badge badge-neutral"
            >
              {tag}
            </span>
          ))}
          {o.eventTags.length === 0 && (
            <span className="text-[12px] text-slate-300">None</span>
          )}
        </div>
      )
    },
    {
      header: "Timestamp",
      accessor: (o) => {
        const timeStr = new Date(o.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit"
        });
        return <span className="num text-[12px] text-slate-500">{timeStr}</span>;
      }
    }
  ];

  // --- Modal Helpers ---
  const handleAddItem = () => {
    setModalItems([...modalItems, { sku: products[0].sku, qty: 1 }]);
  };

  const handleRemoveItem = (index) => {
    const updated = [...modalItems];
    updated.splice(index, 1);
    setModalItems(updated);
  };

  const handleItemChange = (index, sku, qty) => {
    const updated = [...modalItems];
    updated[index] = { sku, qty: Math.max(1, qty) };
    setModalItems(updated);
  };

  const handleAddTag = () => {
    if (tagInput.trim() && !modalTags.includes(tagInput.trim())) {
      setModalTags([...modalTags, tagInput.trim().toLowerCase()]);
      setTagInput("");
    }
  };

  const handleRemoveTag = (t) => {
    setModalTags(modalTags.filter((x) => x !== t));
  };

  const triggerToast = (msg) => {
    setShowToast(msg);
    setTimeout(() => {
      setShowToast(null);
    }, 4500);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setSimError("");
    try {
      if (modalMode === "single") {
        await addOrder({ areaId: modalAreaId, items: modalItems, eventTags: modalTags });
        setIsModalOpen(false);
        setModalItems(products[0] ? [{ sku: products[0].sku, qty: 2 }] : []);
        triggerToast("Order placed — detection sweeping.");
        return;
      }

      // One request: the server generates the whole burst and sweeps detection
      // once (see server/src/modules/orders/orderSimulator.js).
      const summary = await simulateDemand({
        areaId: modalAreaId,
        category: simCategory || undefined,
        orders: simOrders,
        durationMinutes: simMinutes,
        includeBaseline: simIncludeBaseline,
        eventTags: modalTags,
      });

      setIsModalOpen(false);
      const alertNote = summary.alertsCreated
        ? ` · ${summary.alertsCreated} surge alert${summary.alertsCreated > 1 ? "s" : ""} opened`
        : "";
      triggerToast(
        `${summary.ordersCreated} orders · ${summary.totalUnits} units over ${summary.durationMinutes}m${alertNote}`
      );
    } catch (err) {
      setSimError(err.message || "Simulation failed.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {showToast && (
        <div role="status" className="fixed top-5 right-5 z-50 bg-slate-900 text-white rounded-xl px-4 py-3 shadow-lg flex items-center gap-2.5 animate-in fade-in slide-in-from-top-2">
          <Check className="w-4 h-4 shrink-0" />
          <span className="text-[13px] font-medium">{showToast}</span>
        </div>
      )}

      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="page-title">Orders Management</h2>
          <p className="page-sub">
            Ingest orders, monitor the live feed, and simulate a store trading hard to exercise surge detection.
          </p>
        </div>
        <button
          onClick={() => {
            setModalAreaId(areas[0]?._id || "");
            setModalItems(products[0] ? [{ sku: products[0].sku, qty: 2 }] : []);
            setModalTags(["cricket-match"]);
            setIsModalOpen(true);
          }}
          disabled={!areas.length || !products.length}
          className="btn btn-primary shrink-0"
        >
          <Plus className="w-4 h-4" />
          Simulate demand
        </button>
      </div>

      {/* Filters and DataTable */}
      <FilterBar
        areas={areas}
        categories={categories}
        tags={tags}
        selectedArea={selectedArea}
        selectedCategory={selectedCategory}
        selectedTag={selectedTag}
        onAreaChange={setSelectedArea}
        onCategoryChange={setSelectedCategory}
        onTagChange={setSelectedTag}
        onReset={() => {
          setSelectedArea("");
          setSelectedCategory("");
          setSelectedTag("");
        }}
      />

      {/* Data Table */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <span className="label">Order registry · {filteredOrders.length} records</span>
        </div>
        <DataTable data={filteredOrders} columns={columns} itemsPerPage={6} />
      </div>

      {/* SIMULATE / SINGLE ORDER MODAL
          Height is capped at 90vh with only the body scrolling, so the action
          buttons stay reachable on short laptop screens — the previous version
          rendered ~846px tall and pushed them off an 820px viewport. */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-[15px] font-semibold text-slate-900">
                  {modalMode === "single" ? "Place an order" : "Simulate store demand"}
                </h3>
                <p className="text-[12px] text-slate-500 mt-0.5">
                  {modalMode === "single"
                    ? "Ingest a single order through the live pipeline."
                    : "Generate realistic traffic and run detection over it."}
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="icon-btn border-transparent shrink-0"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mode switch */}
            <div className="px-5 pt-4 shrink-0">
              <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
                {[
                  { id: "burst", label: "Simulate demand" },
                  { id: "single", label: "Single order" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModalMode(m.id)}
                    className={`flex-1 py-1.5 text-[13px] font-semibold rounded-md transition-colors cursor-pointer ${
                      modalMode === m.id ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleFormSubmit} className="flex flex-col min-h-0 flex-1">
              {/* Scrollable body */}
              <div className="px-5 py-4 space-y-4 overflow-y-auto min-h-0">
                {/* Target store */}
                <div className="space-y-1.5">
                  <label htmlFor="burst-area" className="label block">Target fulfillment area</label>
                  <select
                    id="burst-area"
                    value={modalAreaId}
                    onChange={(e) => setModalAreaId(e.target.value)}
                    className="input cursor-pointer"
                  >
                    {areas.map((a) => (
                      <option key={a._id} value={a._id}>{a.name}</option>
                    ))}
                  </select>
                </div>

                {modalMode === "single" ? (
                  <>
                    {/* Line items */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="label">Line items</span>
                        <button type="button" onClick={handleAddItem} className="btn btn-ghost btn-sm">
                          <ListPlus className="w-3.5 h-3.5" />
                          Add item
                        </button>
                      </div>
                      <div className="space-y-2">
                        {modalItems.map((item, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <select
                              value={item.sku}
                              onChange={(e) => handleItemChange(idx, e.target.value, item.qty)}
                              className="input flex-1 py-2 cursor-pointer"
                            >
                              {products.map((pr) => (
                                <option key={pr.sku} value={pr.sku}>
                                  {pr.name} ({'\u20b9'}{pr.unitPrice})
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min="1"
                              value={item.qty}
                              onChange={(e) => handleItemChange(idx, item.sku, parseInt(e.target.value) || 1)}
                              className="input num w-16 py-2 text-center"
                              aria-label="Quantity"
                            />
                            {modalItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(idx)}
                                className="icon-btn border-transparent hover:text-rose-600"
                                aria-label="Remove item"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Intensity presets — the primary control, so it leads */}
                    <div className="space-y-2">
                      <span className="label flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-slate-500" />
                        Trading intensity
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {INTENSITY_PRESETS.map((preset) => {
                          const active = simOrders === preset.orders && simMinutes === preset.minutes;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setSimOrders(preset.orders);
                                setSimMinutes(preset.minutes);
                              }}
                              className={`py-2 px-2 rounded-lg border text-left transition-colors cursor-pointer ${
                                active
                                  ? "bg-accent border-accent text-white"
                                  : "border-slate-200 bg-white hover:bg-slate-50"
                              }`}
                            >
                              <span className={`block text-[12px] font-semibold ${active ? "text-white" : "text-slate-800"}`}>
                                {preset.label}
                              </span>
                              <span className={`num block text-[11px] ${active ? "text-white/70" : "text-slate-500"}`}>
                                {preset.orders}/{preset.minutes}m
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Fine tuning */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label htmlFor="sim-category" className="label block">Surging category</label>
                        <select
                          id="sim-category"
                          value={simCategory}
                          onChange={(e) => setSimCategory(e.target.value)}
                          className="input py-2 cursor-pointer capitalize"
                        >
                          <option value="">Any</option>
                          {categories.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="sim-minutes" className="label block">Arrived over</label>
                        <select
                          id="sim-minutes"
                          value={simMinutes}
                          onChange={(e) => setSimMinutes(parseInt(e.target.value, 10))}
                          className="input py-2 cursor-pointer"
                        >
                          {[5, 15, 30, 60].map((m) => (
                            <option key={m} value={m}>Last {m} minutes</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between">
                        <label htmlFor="sim-orders" className="label">Orders in burst</label>
                        <span className="num text-[13px] font-semibold text-slate-900">{simOrders}</span>
                      </div>
                      <input
                        id="sim-orders"
                        type="range"
                        min="5"
                        max="300"
                        step="5"
                        value={simOrders}
                        onChange={(e) => setSimOrders(parseInt(e.target.value, 10))}
                        className="w-full accent-accent cursor-pointer"
                      />
                    </div>

                    {/* Prior-day baseline: without it the detector has nothing to
                        compare against, so the burst can look like it did nothing. */}
                    <label className="flex items-start gap-2.5 rounded-lg bg-slate-50 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={simIncludeBaseline}
                        onChange={(e) => setSimIncludeBaseline(e.target.checked)}
                        className="mt-0.5 accent-accent cursor-pointer shrink-0"
                      />
                      <span>
                        <span className="text-[13px] font-medium text-slate-800 block">
                          Include prior-day trading
                        </span>
                        <span className="text-[12px] text-slate-500 block mt-0.5 leading-snug">
                          Adds 5 days of normal trading at ~30% of this rate, so the surge has a real
                          baseline to beat.
                        </span>
                      </span>
                    </label>
                  </>
                )}

                {/* Event tags — secondary, so it sits last */}
                <div className="space-y-1.5">
                  <span className="label block">Event context tags</span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddTag())}
                      placeholder="e.g. cricket-match, rainfall"
                      className="input flex-1 py-2"
                    />
                    <button type="button" onClick={handleAddTag} className="btn btn-ghost btn-sm">
                      Add
                    </button>
                  </div>
                  {modalTags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {modalTags.map((t, i) => (
                        <span key={i} className="badge badge-info">
                          {t}
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(t)}
                            className="text-accent/60 hover:text-accent ml-0.5"
                            aria-label={`Remove ${t}`}
                          >
                            {'\u00d7'}
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {simError && (
                  <p role="alert" className="text-[13px] text-rose-700 bg-rose-50 rounded-lg px-3 py-2">
                    {simError}
                  </p>
                )}
              </div>

              {/* Pinned footer: a plain-language summary of what will happen,
                  then the actions. */}
              <div className="border-t border-slate-100 px-5 py-4 shrink-0 bg-white">
                {modalMode === "burst" && (
                  <p className="text-[12px] text-slate-500 mb-3 leading-snug">
                    <span className="num text-slate-700">{simOrders}</span> orders over{" "}
                    <span className="num text-slate-700">{simMinutes}m</span> ({'\u2248'}
                    <span className="num text-slate-700">
                      {" "}{Math.round((simOrders / simMinutes) * 10) / 10}
                    </span>{" "}
                    /min) into {areas.find((a) => a._id === modalAreaId)?.name || "the selected store"}
                    {simCategory ? `, weighted to ${simCategory}` : ""}
                    {simIncludeBaseline ? ", plus 5 days of baseline trading" : ""}.
                  </p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button type="button" onClick={() => setIsModalOpen(false)} className="btn btn-ghost">
                    Cancel
                  </button>
                  <button type="submit" disabled={isLoading} className="btn btn-primary">
                    {isLoading ? (
                      <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {isLoading
                      ? "Running\u2026"
                      : modalMode === "single"
                      ? "Place order"
                      : `Simulate ${simOrders} orders`}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
export default OrdersView;
