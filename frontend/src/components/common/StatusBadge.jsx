import { cn } from '../../utils';

const STATUS_STYLES = {
  PLACED: 'bg-sky-50 text-sky-800 ring-sky-200/80',
  ACCEPTED: 'bg-saffron-50 text-saffron-700 ring-saffron-200',
  READY: 'bg-amber-50 text-amber-900 ring-amber-300/80',
  PICKED_UP: 'bg-orange-50 text-orange-800 ring-orange-200',
  DELIVERED: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-800 ring-rose-200',
  PENDING: 'bg-saffron-50 text-saffron-700 ring-saffron-200',
  PAID: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  FAILED: 'bg-rose-50 text-rose-800 ring-rose-200',
  REFUNDED: 'bg-cream-100 text-ink-700 ring-cream-300',
  ONLINE: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  OFFLINE: 'bg-cream-100 text-ink-600 ring-cream-300',
  ADMIN: 'bg-ink-900 text-cream-50 ring-ink-800',
  CUSTOMER: 'bg-tomato-50 text-tomato-700 ring-tomato-200',
  RESTAURANT: 'bg-saffron-50 text-saffron-700 ring-saffron-200',
  RIDER: 'bg-sky-50 text-sky-800 ring-sky-200',
  UP: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  OK: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  DOWN: 'bg-rose-50 text-rose-800 ring-rose-200',
  DEGRADED: 'bg-rose-50 text-rose-800 ring-rose-200',
  CHECKING: 'bg-cream-100 text-ink-600 ring-cream-300',
};

export function StatusBadge({ status, className = '', dot = false }) {
  const key = String(status || '').toUpperCase();
  const style = STATUS_STYLES[key] || 'bg-cream-100 text-ink-700 ring-cream-300';
  const label = key.replaceAll('_', ' ') || 'UNKNOWN';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ring-1 ring-inset',
        style,
        className
      )}
    >
      {dot ? (
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full bg-current',
            key === 'ONLINE' || key === 'UP' || key === 'OK' ? 'animate-pulse-dot' : ''
          )}
        />
      ) : null}
      {label}
    </span>
  );
}
