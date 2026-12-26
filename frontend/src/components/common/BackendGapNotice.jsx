import { Info } from 'lucide-react';
import { cn } from '../../utils';

export function BackendGapNotice({ title, endpoint, description, className = '' }) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-2xl border border-saffron-200 bg-saffron-50/75 p-4 text-sm text-ink-800',
        className
      )}
      role="status"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-saffron-600" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-semibold text-ink-900">{title}</p>
        <p className="text-xs leading-relaxed text-ink-600">{description}</p>
        {endpoint ? (
          <p className="text-[11px] text-saffron-700">
            Missing backend endpoint:{' '}
            <code className="rounded-md bg-white/80 px-1.5 py-0.5 font-mono font-semibold text-ink-800 ring-1 ring-saffron-200">
              {endpoint}
            </code>
          </p>
        ) : null}
      </div>
    </div>
  );
}
