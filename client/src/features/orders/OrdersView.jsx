import React, { useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { DataTable } from "../../components/DataTable";
import { FilterBar } from "../../components/FilterBar";
import { Plus, X, ListPlus, Send, Check, Flame } from "lucide-react";

export const OrdersView = () => {
  const {
    products,
    areas,
    orders,
    addOrder,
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
  const [repeatCount, setRepeatCount] = useState(1);
  const [showToast, setShowToast] = useState(null);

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
        <span className="font-mono font-extrabold text-brand-blue block text-xs">
          {o._id.toUpperCase()}
        </span>
      ),
      sortKey: "_id"
    },
    {
      header: "Area",
      accessor: (o) => {
        const area = areas.find((a) => a._id === o.areaId);
        return <span className="font-bold text-slate-800">{area?.name || o.areaId}</span>;
      },
      sortKey: "areaId"
    },
    {
      header: "Items",
      accessor: (o) => (
        <div className="max-w-xs space-y-0.5 text-xs">
          {o.items.map((item, i) => (
            <div key={i} className="text-slate-500 font-medium">
              {item.qty} × <span className="text-slate-700">{item.name}</span>
            </div>
          ))}
          <span className="text-[10px] font-bold text-slate-400">
            {o.items.reduce((acc, item) => acc + item.qty, 0)} Units total
          </span>
        </div>
      )
    },
    {
      header: "Total",
      accessor: (o) => (
        <span className="font-mono font-bold text-slate-900">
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
              className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-brand-blue/5 border border-brand-coral/20 text-brand-blue uppercase tracking-wider"
            >
              {tag}
            </span>
          ))}
          {o.eventTags.length === 0 && (
            <span className="text-xs text-slate-300 italic">None</span>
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
        return <span className="text-slate-400 font-mono text-xs">{timeStr}</span>;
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

  // Submit Order Creation
  const handleFormSubmit = async (e) => {
    e.preventDefault();
    try {
      // Execute N-times as a burst to simulate surge trigger
      for (let i = 0; i < repeatCount; i++) {
        await addOrder({
          areaId: modalAreaId,
          items: modalItems,
          eventTags: modalTags
        });
      }

      setIsModalOpen(false);
      // Reset Modal values
      setModalItems(products[0] ? [{ sku: products[0].sku, qty: 2 }] : []);
      setModalTags(["cricket-match"]);
      
      const burstNote = repeatCount > 1 ? ` (burst x${repeatCount})` : "";
      triggerToast(`Order placed${burstNote} — surge detection running!`);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {showToast && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 border border-slate-800 text-white rounded-3xl px-6 py-4 shadow-xl flex items-center gap-3 animate-bounce">
          <div className="p-1.5 rounded-full bg-brand-blue text-white">
            <Check className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold">{showToast}</div>
            <div className="text-[10px] text-slate-400 font-mono">
              Analyzing orders... demand hotspots calculated.
            </div>
          </div>
        </div>
      )}

      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-display tracking-tight flex items-center gap-2">
            Orders Management
          </h2>
          <p className="text-xs text-slate-500 font-sans mt-0.5">
            Ingest orders, monitor transactions, and manually inject transaction spikes to test surge trigger limits.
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
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-bold rounded-full shadow-lg shadow-brand-blue/15 cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Plus className="w-4 h-4" />
          Create Order SPIKE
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
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider font-mono">
            Order Registry ({filteredOrders.length} records)
          </span>
        </div>
        <DataTable data={filteredOrders} columns={columns} itemsPerPage={6} />
      </div>

      {/* NEW ORDER / BURST MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flame className="w-5 h-5 text-rose-500 fill-rose-500" />
                <h3 className="text-base font-bold text-slate-800 font-display">
                  Inject Simulated Demand Burst
                </h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
              {/* Select Area */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wide block">
                  Target Fulfillment Area
                </label>
                <select
                  value={modalAreaId}
                  onChange={(e) => setModalAreaId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-700 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue outline-none"
                >
                  {areas.map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-400 block font-mono">
                  Select which micro-fulfillment center (dark store) receives this demand load.
                </span>
              </div>

              {/* Items Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wide block">
                    Product LineItems
                  </label>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-blue hover:text-brand-blue/90 bg-brand-blue/5 hover:bg-brand-blue/10 px-2.5 py-1 rounded-md"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    Add Item
                  </button>
                </div>

                <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                  {modalItems.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <select
                        value={item.sku}
                        onChange={(e) => handleItemChange(idx, e.target.value, item.qty)}
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 focus:ring-2 focus:ring-brand-blue/20 outline-none"
                      >
                        {products.map((p) => (
                          <option key={p.sku} value={p.sku}>
                            {p.name} (₹{p.unitPrice})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        value={item.qty}
                        onChange={(e) =>
                          handleItemChange(idx, item.sku, parseInt(e.target.value) || 1)
                        }
                        className="w-16 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-center focus:ring-2 focus:ring-brand-blue/20 outline-none"
                        placeholder="Qty"
                      />
                      {modalItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          className="text-slate-400 hover:text-rose-600 p-1 rounded-lg hover:bg-rose-50 transition-all"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Event Tags */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wide block">
                  Simulate Event Context (Tags)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddTag())}
                    placeholder="e.g. cricket-match, rainfall, holiday"
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-brand-blue"
                  />
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="px-3 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold rounded-xl"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {modalTags.map((t, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-brand-blue/5 text-brand-blue border border-brand-coral/20 font-mono uppercase"
                    >
                      {t}
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(t)}
                        className="text-brand-blue hover:text-brand-blue/80 font-bold font-sans text-[9px] ml-1"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {/* Repeat Multiplier Block - Required feature */}
              <div className="bg-rose-50/40 border border-rose-100 rounded-2xl p-4 space-y-2">
                <label className="text-xs font-bold text-rose-800 uppercase tracking-wide block flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-rose-500 fill-rose-500" />
                  Demand Burst Factor (Multiplier)
                </label>
                <p className="text-[10px] text-rose-600 leading-normal font-sans">
                  Simulate concurrent user transactions in parallel. Choosing high values triggers instant, explainable surges in real-time.
                </p>
                <div className="grid grid-cols-4 gap-2 pt-1.5">
                  {[1, 5, 10, 20].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setRepeatCount(num)}
                      className={`py-2.5 text-xs font-bold rounded-xl border font-mono transition-all ${
                        repeatCount === num
                           ? "bg-rose-500 border-rose-500 text-white shadow-sm"
                           : "border-slate-200 text-slate-600 bg-white hover:bg-slate-50"
                      }`}
                    >
                      × {num}
                    </button>
                  ))}
                </div>
              </div>

              {/* Submit Buttons */}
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
                  <Send className="w-3.5 h-3.5" />
                  {isLoading ? "Simulating Spike..." : `Inject Spike (${repeatCount} Orders)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
export default OrdersView;
