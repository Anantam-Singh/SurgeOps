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
    <div className="card p-4 flex flex-wrap gap-3 items-center justify-between">
      <div className="flex flex-wrap items-center gap-2">
        <Filter className="w-4 h-4 text-slate-500 mr-1" />

        <label className="sr-only" htmlFor="filter-area">Filter by area</label>
        <select
          id="filter-area"
          value={selectedArea}
          onChange={(e) => onAreaChange(e.target.value)}
          className="input w-auto py-2 text-[13px] cursor-pointer"
        >
          <option value="">All areas</option>
          {areas.map((a) => (
            <option key={a._id} value={a._id}>
              {a.name}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="filter-category">Filter by category</label>
        <select
          id="filter-category"
          value={selectedCategory}
          onChange={(e) => onCategoryChange(e.target.value)}
          className="input w-auto py-2 text-[13px] cursor-pointer capitalize"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="filter-tag">Filter by tag</label>
        <select
          id="filter-tag"
          value={selectedTag}
          onChange={(e) => onTagChange(e.target.value)}
          className="input w-auto py-2 text-[13px] cursor-pointer capitalize"
        >
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <button onClick={onReset} className="btn btn-ghost btn-sm" title="Reset filters">
        <RotateCcw className="w-3.5 h-3.5" />
        Reset
      </button>
    </div>
  );
};
export default FilterBar;
