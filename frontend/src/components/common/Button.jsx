import { Loader2 } from 'lucide-react';
import { cn } from '../../utils';

const VARIANTS = {
  primary:
    'bg-gradient-to-b from-tomato-500 to-tomato-600 text-white hover:from-tomato-600 hover:to-tomato-700 focus-visible:ring-tomato-500 shadow-warm active:scale-[0.98]',
  inverted:
    'bg-white text-tomato-700 hover:bg-cream-50 focus-visible:ring-white shadow-card active:scale-[0.98]',
  secondary:
    'bg-white text-ink-800 border border-cream-300 hover:bg-cream-100/70 hover:border-cream-400 focus-visible:ring-cream-400 shadow-sm active:scale-[0.98]',
  dark:
    'bg-ink-900 text-cream-50 hover:bg-ink-800 focus-visible:ring-ink-700 shadow-sm active:scale-[0.98]',
  danger:
    'bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-500 shadow-sm active:scale-[0.98]',
  ghost:
    'bg-transparent text-ink-700 hover:bg-cream-100 hover:text-ink-900 focus-visible:ring-cream-400',
  success:
    'bg-emerald-700 text-white hover:bg-emerald-800 focus-visible:ring-emerald-600 shadow-sm active:scale-[0.98]',
};

const SIZES = {
  sm: 'px-3.5 py-1.5 text-xs gap-1.5',
  md: 'px-4 py-2.5 text-sm gap-2',
  lg: 'px-6 py-3 text-sm gap-2',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className = '',
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center rounded-xl font-semibold transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-cream-50 disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100',
        VARIANTS[variant] || VARIANTS.primary,
        SIZES[size] || SIZES.md,
        className
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
