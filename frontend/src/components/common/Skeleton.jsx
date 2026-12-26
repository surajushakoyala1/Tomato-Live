import { cn } from '../../utils';

export function Skeleton({ className = '' }) {
  return <div className={cn('skeleton-shimmer rounded-lg', className)} aria-hidden="true" />;
}

export function SkeletonCard({ withImage = false }) {
  return (
    <div
      aria-busy="true"
      className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-card"
    >
      {withImage ? <Skeleton className="aspect-[16/10] w-full rounded-none" /> : null}
      <div className="p-5">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="mt-3 h-6 w-3/4" />
        <Skeleton className="mt-4 h-3 w-full" />
        <Skeleton className="mt-2 h-3 w-2/3" />
      </div>
    </div>
  );
}
