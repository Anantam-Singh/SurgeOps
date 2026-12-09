import React, { useState } from "react";
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

export function DataTable({
  data,
  columns,
  initialSortKey,
  onSort,
  itemsPerPage = 5
}) {
  const [currentPage, setCurrentPage] = useState(1);
  const [sortKey, setSortKey] = useState(initialSortKey);
  const [sortDirection, setSortDirection] = useState("desc");

  // Local sorting if no external onSort is provided
  const handleSort = (key) => {
    let newDirection = "asc";
    if (sortKey === key) {
      newDirection = sortDirection === "asc" ? "desc" : "asc";
    }
    setSortKey(key);
    setSortDirection(newDirection);

    if (onSort) {
      onSort(key, newDirection);
    }
  };

  // Pagination logic
  const totalPages = Math.ceil(data.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedData = data.slice(startIndex, startIndex + itemsPerPage);

  const goToPage = (page) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  // Windowed pagination: rendering one button per page produced a 60+ button
  // strip on the orders table. Show first/last, a window around the current
  // page, and ellipses for the rest.
  const pageWindow = (() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages = new Set([1, totalPages, currentPage, currentPage - 1, currentPage + 1]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
    const out = [];
    let prev = 0;
    for (const p of sorted) {
      if (p - prev > 1) out.push("gap");
      out.push(p);
      prev = p;
    }
    return out;
  })();

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-white border-b border-hairline">
              {columns.map((col, index) => (
                <th
                  key={index}
                  className={`label sticky top-0 z-10 bg-white h-11 px-4 font-medium select-none ${col.sortKey ? "cursor-pointer" : ""} ${
                    col.className || ""
                  }`}
                  onClick={() => col.sortKey && handleSort(col.sortKey)}
                >
                  <div className="flex items-center gap-1">
                    <span>{col.header}</span>
                    {col.sortKey && sortKey === col.sortKey && (
                      <span className="text-accent">
                        {sortDirection === "asc" ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </span>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {paginatedData.length > 0 ? (
              paginatedData.map((item, rowIndex) => (
                <tr
                  key={rowIndex}
                  className="hover:bg-slate-50/50 transition-colors duration-150 text-slate-700"
                >
                  {columns.map((col, colIndex) => (
                    <td key={colIndex} className={`px-4 py-3 align-middle ${col.className || ""}`}>
                      {col.accessor(item)}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length} className="p-8 text-center text-slate-500 font-medium">
                  No records found matching criteria.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination controls */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 px-5 py-3">
          <span className="text-[12px] text-slate-500">
            <span className="num">
              {startIndex + 1}–{Math.min(startIndex + itemsPerPage, data.length)}
            </span>{" "}
            of <span className="num">{data.length}</span>
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage === 1}
              className="icon-btn p-1.5 disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            {pageWindow.map((page, i) =>
              page === "gap" ? (
                <span key={`gap-${i}`} className="px-1 text-slate-300 select-none">
                  …
                </span>
              ) : (
                <button
                  key={page}
                  onClick={() => goToPage(page)}
                  aria-current={currentPage === page ? "page" : undefined}
                  className={`num w-7 h-7 flex items-center justify-center text-[12px] font-medium rounded-md transition-colors cursor-pointer ${
                    currentPage === page
                      ? "bg-accent text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {page}
                </button>
              )
            )}
            <button
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage === totalPages}
              className="icon-btn p-1.5 disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
export default DataTable;
