import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center bg-cream-50 px-4 text-center">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-white text-tomato-500 shadow-card ring-1 ring-cream-200">
        <Compass className="h-8 w-8" aria-hidden="true" />
      </div>
      <h1 className="font-display text-3xl font-extrabold text-ink-900">Page Not Found</h1>
      <p className="mt-2 max-w-md text-sm text-ink-600">
        The page you requested does not exist in Tomato Live.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-tomato-500 to-tomato-600 px-6 py-3 text-sm font-semibold text-white shadow-warm transition-all duration-150 hover:from-tomato-600 hover:to-tomato-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-tomato-500 focus-visible:ring-offset-2 focus-visible:ring-offset-cream-50 active:scale-[0.98]"
      >
        Go Home
      </Link>
    </div>
  );
}
