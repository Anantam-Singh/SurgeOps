import React from "react";

export const SkeletonLine = ({ className = "" }) => (
  <div className={`bg-slate-200 animate-pulse rounded-full ${className}`} />
);

export const KpiCardSkeleton = () => (
  <div className="bg-white border border-slate-200/60 rounded-3xl p-6 shadow-xs relative overflow-hidden">
    <div className="flex items-center justify-between mb-3">
      <SkeletonLine className="w-24 h-3.5" />
      <div className="w-10 h-10 bg-slate-200 animate-pulse rounded-2xl" />
    </div>
    <div className="flex items-baseline justify-between gap-2 mt-4">
      <SkeletonLine className="w-16 h-8" />
      <SkeletonLine className="w-20 h-5" />
    </div>
    {/* Micro-chart placeholder skeleton */}
    <div className="mt-4 pt-3 border-t border-slate-50 flex items-end gap-1 h-8">
      <div className="bg-slate-200 animate-pulse h-1/2 w-full rounded-sm" />
      <div className="bg-slate-200 animate-pulse h-3/4 w-full rounded-sm" />
      <div className="bg-slate-200 animate-pulse h-2/3 w-full rounded-sm" />
      <div className="bg-slate-200 animate-pulse h-full w-full rounded-sm" />
      <div className="bg-slate-200 animate-pulse h-1/2 w-full rounded-sm" />
    </div>
  </div>
);

export const AlertsSkeleton = () => (
  <div className="space-y-3">
    {[1, 2, 3].map((i) => (
      <div key={i} className="flex items-center justify-between p-4 bg-slate-50/40 rounded-2xl border border-slate-100">
        <div className="flex items-center gap-3.5 w-2/3">
          <div className="w-2 h-2 rounded-full bg-slate-200 animate-pulse shrink-0" />
          <div className="space-y-2 w-full">
            <SkeletonLine className="w-1/2 h-4" />
            <SkeletonLine className="w-3/4 h-3" />
          </div>
        </div>
        <SkeletonLine className="w-16 h-6" />
      </div>
    ))}
  </div>
);

export const TopAreasSkeleton = () => (
  <div className="space-y-4">
    {[1, 2, 3].map((i) => (
      <div key={i} className="flex items-center justify-between p-2.5">
        <div className="flex items-center gap-3 w-2/3">
          <div className="w-7 h-7 rounded-xl bg-slate-200 animate-pulse shrink-0" />
          <div className="space-y-1.5 w-full">
            <SkeletonLine className="w-1/3 h-3.5" />
            <SkeletonLine className="w-1/2 h-2.5" />
          </div>
        </div>
        <div className="space-y-1.5 flex flex-col items-end">
          <SkeletonLine className="w-10 h-3.5" />
          <SkeletonLine className="w-8 h-2.5" />
        </div>
      </div>
    ))}
  </div>
);

export const ChartSkeleton = () => (
  <div className="bg-white border border-slate-200 rounded-[2rem] p-6 md:p-8 shadow-xs">
    <div className="flex items-center justify-between mb-6">
      <div className="space-y-2 w-1/3">
        <SkeletonLine className="w-2/3 h-4" />
        <SkeletonLine className="w-1/2 h-3" />
      </div>
      <SkeletonLine className="w-24 h-5" />
    </div>
    {/* Mimic waves or bars */}
    <div className="h-44 w-full border-b border-l border-slate-100 flex items-end justify-between px-4 pb-2">
      {[45, 60, 30, 80, 50, 95, 70, 35, 65, 55, 40, 85].map((h, i) => (
        <div
          key={i}
          style={{ height: `${h}%` }}
          className="bg-slate-100 animate-pulse w-full mx-1.5 rounded-t-md"
        />
      ))}
    </div>
    <div className="flex justify-between mt-3 px-4">
      <SkeletonLine className="w-8 h-2.5" />
      <SkeletonLine className="w-8 h-2.5" />
      <SkeletonLine className="w-8 h-2.5" />
      <SkeletonLine className="w-8 h-2.5" />
    </div>
  </div>
);

export const RecommendationCardSkeleton = () => (
  <div className="bg-white border border-slate-200/60 rounded-3xl p-6 shadow-xs overflow-hidden">
    <div className="flex justify-between items-center mb-5">
      <SkeletonLine className="w-24 h-5" />
      <SkeletonLine className="w-16 h-4" />
    </div>
    
    <div className="flex items-center justify-between gap-3 my-4">
      <div className="space-y-2 w-1/3">
        <SkeletonLine className="w-2/3 h-3.5" />
        <SkeletonLine className="w-full h-4" />
      </div>
      <div className="w-1/3 flex justify-center">
        <div className="w-8 h-8 rounded-full bg-slate-200 animate-pulse" />
      </div>
      <div className="space-y-2 w-1/3 flex flex-col items-end">
        <SkeletonLine className="w-2/3 h-3.5" />
        <SkeletonLine className="w-full h-4" />
      </div>
    </div>

    <div className="mt-5 p-4 bg-slate-50/50 rounded-2xl border border-slate-100 space-y-2">
      <SkeletonLine className="w-1/3 h-4" />
      <SkeletonLine className="w-1/2 h-3" />
    </div>

    <div className="mt-4 pt-4 border-t border-slate-100 flex gap-3">
      <div className="flex-1 h-9 bg-slate-200 animate-pulse rounded-full" />
      <div className="flex-1 h-9 bg-slate-200 animate-pulse rounded-full" />
    </div>
  </div>
);
