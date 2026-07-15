import React from "react";
import { Filter, RotateCcw } from "lucide-react";

export const FilterBar = ({
  areas,
  categories,
  tags,
  selectedArea,
  selectedCategory,
  selectedTag,
  onAreaChange,
  onCategoryChange,
  onTagChange,
  onReset
}) => {
  return (
    <div className="bg-white border border-slate-200 rounded-[2rem] p-6 shadow-sm flex flex-wrap gap-4 items-center justify-between">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-slate-800 mr-2">
          <Filter className="w-4 h-4 text-brand-blue" />
          <span className="text-xs font-extrabold uppercase tracking-widest font-sans">Filters</span>
        </div>

        {/* Area dropdown */}
        <div className="flex flex-col gap-1">
          <select
            id="filter-area"
            value={selectedArea}
            onChange={(e) => onAreaChange(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-full px-4 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all cursor-pointer"
          >
            <option value="">All Areas</option>
            {areas.map((a) => (
              <option key={a._id} value={a._id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        {/* Category dropdown */}
        <div className="flex flex-col gap-1">
          <select
            id="filter-category"
            value={selectedCategory}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-full px-4 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all cursor-pointer capitalize"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {/* Tag dropdown */}
        <div className="flex flex-col gap-1">
          <select
            id="filter-tag"
            value={selectedTag}
            onChange={(e) => onTagChange(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-full px-4 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all cursor-pointer capitalize"
          >
            <option value="">All Tags</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      <button
        onClick={onReset}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-blue bg-white border border-brand-coral hover:bg-brand-coral/5 px-4 py-2 rounded-full transition-all cursor-pointer shadow-xs"
        title="Reset Filters"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        Reset
      </button>
    </div>
  );
};
export default FilterBar;
