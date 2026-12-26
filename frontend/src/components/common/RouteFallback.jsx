import { Loader2 } from 'lucide-react';
import { SkeletonCard } from './Skeleton';

export function RouteFallback() {
  return (
    <div className="space-y-6" role="status" aria-live="polite" aria-label="Loading page">
      <div className="h-7 w-56 animate-pulse rounded-lg bg-slate-200" />
      <div className="grid gap-4 sm:grid-cols-3">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
      <SkeletonCard />
    </div>
  );
}

export function FullScreenFallback() {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-slate-50 p-6"
      role="status"
      aria-live="polite"
      aria-label="Loading Tomato Live"
    >
      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-medium text-slate-700 shadow-card">
        <Loader2 className="h-4 w-4 animate-spin text-tomato-600" aria-hidden="true" />
        <span>Loading Tomato Live…</span>
      </div>
    </div>
  );
}

export function MapFallback({ heightClass = 'h-[360px]' }) {
  return (
    <div
      className={`flex items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 ${heightClass}`}
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-tomato-600" aria-hidden="true" />
        Loading interactive map…
      </span>
    </div>
  );
}

export function ChartFallback({ heightClass = 'h-[260px]' }) {
  return (
    <div
      className={`flex items-center justify-center rounded-xl bg-slate-50 text-xs font-medium text-slate-500 ${heightClass}`}
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-tomato-600" aria-hidden="true" />
        Loading analytics chart…
      </span>
    </div>
  );
}
