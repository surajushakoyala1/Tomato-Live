import { Flame } from 'lucide-react';
import { cn } from '../../utils';

export function Logo({ compact = false, dark = false, className = '' }) {
  return (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tomato-600 text-white shadow-sm">
        <Flame className="h-5 w-5" aria-hidden="true" />
      </div>
      {!compact ? (
        <div className="leading-tight">
          <p className={cn('text-sm font-extrabold tracking-tight', dark ? 'text-white' : 'text-slate-900')}>
            Tomato <span className="text-tomato-600">Live</span>
          </p>
          <p className={cn('text-[10px] font-medium', dark ? 'text-slate-400' : 'text-slate-500')}>
            Real-Time Dispatch
          </p>
        </div>
      ) : null}
    </div>
  );
}
