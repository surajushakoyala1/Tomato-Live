import { cn } from '../../utils';

const STATUS_STYLES = {
  PLACED: 'bg-sky-50 text-sky-700 ring-sky-200',
  ACCEPTED: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  READY: 'bg-amber-50 text-amber-800 ring-amber-200',
  PICKED_UP: 'bg-violet-50 text-violet-700 ring-violet-200',
  DELIVERED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 ring-rose-200',
  PENDING: 'bg-amber-50 text-amber-800 ring-amber-200',
  PAID: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  FAILED: 'bg-rose-50 text-rose-700 ring-rose-200',
  REFUNDED: 'bg-slate-100 text-slate-700 ring-slate-200',
  ONLINE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  OFFLINE: 'bg-slate-100 text-slate-600 ring-slate-200',
  ADMIN: 'bg-slate-900 text-white ring-slate-800',
  CUSTOMER: 'bg-tomato-50 text-tomato-700 ring-tomato-200',
  RESTAURANT: 'bg-amber-50 text-amber-800 ring-amber-200',
  RIDER: 'bg-blue-50 text-blue-700 ring-blue-200',
  UP: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  OK: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  DOWN: 'bg-rose-50 text-rose-700 ring-rose-200',
  DEGRADED: 'bg-rose-50 text-rose-700 ring-rose-200',
  CHECKING: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export function StatusBadge({ status, className = '', dot = false }) {
  const key = String(status || '').toUpperCase();
  const style = STATUS_STYLES[key] || 'bg-slate-100 text-slate-700 ring-slate-200';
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
