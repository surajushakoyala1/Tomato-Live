import { Check, XCircle } from 'lucide-react';
import { ORDER_LIFECYCLE, ORDER_STATUS } from '../../constants';
import { cn } from '../../utils';

export function OrderStepper({ status }) {
  const isCancelled = status === ORDER_STATUS.CANCELLED;
  const activeIndex = ORDER_LIFECYCLE.indexOf(status);

  if (isCancelled) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-800">
        <XCircle className="h-5 w-5 shrink-0 text-rose-600" />
        <div>
          <p className="text-sm font-semibold">Order Cancelled</p>
          <p className="text-xs text-rose-700">This order is in a terminal cancelled state.</p>
        </div>
      </div>
    );
  }

  return (
    <ol className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      {ORDER_LIFECYCLE.map((step, index) => {
        const completed = activeIndex > index;
        const current = activeIndex === index;

        return (
          <li key={step} className="flex flex-1 items-center gap-2 sm:flex-col sm:gap-1.5">
            <div className="flex w-full items-center sm:justify-center">
              <div
                className={cn(
                  'hidden h-0.5 flex-1 sm:block',
                  index === 0 ? 'bg-transparent' : completed || current ? 'bg-tomato-500' : 'bg-slate-200'
                )}
              />
              <div
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition',
                  completed
                    ? 'bg-tomato-600 text-white'
                    : current
                      ? 'bg-tomato-50 text-tomato-700 ring-2 ring-tomato-600'
                      : 'bg-slate-100 text-slate-400 ring-1 ring-slate-200'
                )}
              >
                {completed ? <Check className="h-4 w-4" /> : index + 1}
              </div>
              <div
                className={cn(
                  'hidden h-0.5 flex-1 sm:block',
                  index === ORDER_LIFECYCLE.length - 1
                    ? 'bg-transparent'
                    : completed
                      ? 'bg-tomato-500'
                      : 'bg-slate-200'
                )}
              />
            </div>
            <span
              className={cn(
                'text-xs font-medium',
                current
                  ? 'text-tomato-700'
                  : completed
                    ? 'text-slate-800'
                    : 'text-slate-400'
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
