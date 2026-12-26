import { Flame } from 'lucide-react';
import { cn } from '../../utils';

export function Logo({ compact = false, dark = false, className = '' }) {
  return (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-tomato-500 via-tomato-600 to-orange-500 text-white shadow-warm">
        <Flame className="h-5 w-5 fill-white/20" aria-hidden="true" />
      </div>
      {!compact ? (
        <div className="leading-tight">
          <p
            className={cn(
              'font-display text-base font-extrabold tracking-tight',
              dark ? 'text-cream-50' : 'text-ink-900'
            )}
          >
            Tomato <span className={dark ? 'text-tomato-200' : 'text-tomato-600'}>Live</span>
          </p>
          <p
            className={cn(
              'text-[10px] font-semibold uppercase tracking-[0.14em]',
              dark ? 'text-cream-100/90' : 'text-ink-500'
            )}
          >
            Fresh • Fast • Live
          </p>
        </div>
      ) : null}
    </div>
  );
}
