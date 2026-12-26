import { cn } from '../../utils';

export function Card({ children, className = '', ...props }) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-cream-200 bg-white shadow-card transition-shadow duration-200',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, className = '' }) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-b border-cream-100 px-6 py-4',
        className
      )}
    >
      <div>
        <h3 className="font-display text-base font-bold text-ink-900">{title}</h3>
        {subtitle ? <p className="mt-0.5 text-xs text-ink-500">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function CardBody({ children, className = '' }) {
  return <div className={cn('p-6', className)}>{children}</div>;
}
