import { Info } from 'lucide-react';
import { cn } from '../../utils';

export function BackendGapNotice({ title, endpoint, description, className = '' }) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900',
        className
      )}
      role="status"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-semibold text-amber-950">{title}</p>
        <p className="text-xs leading-relaxed text-amber-800">{description}</p>
        {endpoint ? (
          <p className="text-[11px] text-amber-700">
            Missing backend endpoint:{' '}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-medium">
              {endpoint}
            </code>
          </p>
        ) : null}
      </div>
    </div>
  );
}
