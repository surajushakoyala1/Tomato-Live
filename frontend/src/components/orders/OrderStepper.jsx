import { Check, XCircle } from 'lucide-react';
import { ORDER_LIFECYCLE, ORDER_STATUS } from '../../constants';
import { cn } from '../../utils';

export function OrderStepper({ status }) {
  const isCancelled = status === ORDER_STATUS.CANCELLED;
  const activeIndex = ORDER_LIFECYCLE.indexOf(status);

  if (isCancelled) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-rose-800">
        <XCircle className="h-5 w-5 shrink-0 text-rose-600" />
        <div>
          <p className="font-display text-sm font-bold">Order Cancelled</p>
          <p className="text-xs text-rose-700">This order is in a terminal cancelled state.</p>
        </div>
      </div>
    );
  }

  return (
    <ol className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      {ORDER_LIFECYCLE.map((step, index) => {
        const completed = activeIndex > index;
        const current = activeIndex === index;

        return (
          <li key={step} className="flex flex-1 items-center gap-3 sm:flex-col sm:gap-2">
            <div className="flex w-full items-center sm:justify-center">
              <div
                className={cn(
                  'hidden h-1 flex-1 rounded-full transition-colors sm:block',
                  index === 0
                    ? 'bg-transparent'
                    : completed || current
                      ? 'bg-gradient-to-r from-tomato-500 to-orange-500'
                      : 'bg-cream-200'
                )}
              />
              <div
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all',
                  completed
                    ? 'bg-gradient-to-br from-tomato-500 to-orange-500 text-white shadow-warm'
                    : current
                      ? 'bg-tomato-50 text-tomato-700 ring-2 ring-tomato-600 ring-offset-2 ring-offset-white'
                      : 'bg-cream-100 text-ink-400 ring-1 ring-cream-200'
                )}
              >
                {completed ? <Check className="h-4 w-4 stroke-[2.5]" /> : index + 1}
              </div>
              <div
                className={cn(
                  'hidden h-1 flex-1 rounded-full transition-colors sm:block',
                  index === ORDER_LIFECYCLE.length - 1
                    ? 'bg-transparent'
                    : completed
                      ? 'bg-gradient-to-r from-orange-500 to-tomato-500'
                      : 'bg-cream-200'
                )}
              />
            </div>
            <span
              className={cn(
                'text-xs font-semibold tracking-wide',
                current ? 'text-tomato-700' : completed ? 'text-ink-900' : 'text-ink-400'
              )}
            >
              {step.replaceAll('_', ' ')}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
