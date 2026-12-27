import { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { ArrowRight, ExternalLink, Menu, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { API_BASE_URL, ROLE_HOME_ROUTE } from '../../constants';
import { cn } from '../../utils';
import { Logo } from '../common/Logo';
import { Button } from '../common/Button';

const NAV_LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Restaurants', to: '/restaurants' },
  { label: 'How It Works', to: '/#how-it-works' },
  { label: 'Features', to: '/#features' },
];

export function PublicLayout() {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const dashboardRoute = ROLE_HOME_ROUTE[user?.role] || '/profile';
  const swaggerUrl = API_BASE_URL ? `${API_BASE_URL}/docs/` : null;

  return (
    <div className="flex min-h-screen flex-col bg-cream-50 text-ink-900">
      <header className="sticky top-0 z-40 border-b border-cream-200/80 bg-cream-50/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="shrink-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-tomato-500"
            onClick={() => setMobileOpen(false)}
          >
            <Logo />
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((item) => {
              const isHash = item.to.includes('#');
              const active =
                !isHash &&
                (item.to === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.to));

              if (isHash) {
                return (
                  <a
                    key={item.label}
                    href={item.to}
                    className="rounded-xl px-3.5 py-2 text-sm font-semibold text-ink-600 transition hover:bg-cream-200/60 hover:text-ink-900"
                  >
                    {item.label}
                  </a>
                );
              }

              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className={cn(
                    'rounded-xl px-3.5 py-2 text-sm font-semibold transition',
                    active
                      ? 'bg-tomato-50 text-tomato-700'
                      : 'text-ink-600 hover:bg-cream-200/60 hover:text-ink-900'
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            {isAuthenticated ? (
              <>
                <span className="max-w-[140px] truncate text-xs font-medium text-ink-600">
                  {user?.name}
                </span>
                <Link to={dashboardRoute}>
                  <Button size="sm">
                    Go to Dashboard <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-xl px-4 py-2 text-sm font-semibold text-ink-700 transition hover:bg-cream-200/60 hover:text-ink-900"
                >
                  Log in
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center justify-center rounded-xl bg-gradient-to-b from-tomato-500 to-tomato-600 px-4 py-2 text-sm font-semibold text-white shadow-warm transition hover:from-tomato-600 hover:to-tomato-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-tomato-500 focus-visible:ring-offset-2 focus-visible:ring-offset-cream-50 active:scale-[0.98]"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-cream-200 bg-white text-ink-700 shadow-sm md:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileOpen ? (
          <div className="border-t border-cream-200 bg-white px-4 py-4 shadow-elevated md:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {NAV_LINKS.map((item) =>
                item.to.includes('#') ? (
                  <a
                    key={item.label}
                    href={item.to}
                    onClick={() => setMobileOpen(false)}
                    className="rounded-xl px-3.5 py-2.5 text-sm font-semibold text-ink-700 hover:bg-cream-100"
                  >
                    {item.label}
                  </a>
                ) : (
                  <Link
                    key={item.label}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className="rounded-xl px-3.5 py-2.5 text-sm font-semibold text-ink-700 hover:bg-cream-100"
                  >
                    {item.label}
                  </Link>
                )
              )}
            </nav>

            <div className="mt-4 flex flex-col gap-2 border-t border-cream-200 pt-4">
              {isAuthenticated ? (
                <Link to={dashboardRoute} onClick={() => setMobileOpen(false)}>
                  <Button className="w-full">
                    Go to Dashboard <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              ) : (
                <>
                  <Link
                    to="/login"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center justify-center rounded-xl border border-cream-300 bg-white px-4 py-2.5 text-sm font-semibold text-ink-800"
                  >
                    Log in
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center justify-center rounded-xl bg-gradient-to-b from-tomato-500 to-tomato-600 px-4 py-2.5 text-sm font-semibold text-white shadow-warm"
                  >
                    Sign up
                  </Link>
                </>
              )}
            </div>
          </div>
        ) : null}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="mt-16 border-t border-ink-800 bg-ink-900 text-cream-100">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
          <div className="space-y-4 md:col-span-2">
            <Logo dark />
            <p className="max-w-md text-sm leading-relaxed text-cream-200/80">
              Real-time food order dispatch and live rider tracking powered by Node.js, MongoDB
              Atlas, Redis GEO, BullMQ workers, Server-Sent Events, and grounded Gemini AI support.
            </p>
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-saffron-300">
              Explore
            </p>
            <ul className="mt-3 space-y-2.5 text-sm text-cream-200/85">
              <li>
                <Link to="/" className="transition hover:text-white">
                  Home
                </Link>
              </li>
              <li>
                <Link to="/restaurants" className="transition hover:text-white">
                  Browse Restaurants
                </Link>
              </li>
              <li>
                <Link to="/login" className="transition hover:text-white">
                  Log in
                </Link>
              </li>
              <li>
                <Link to="/register" className="transition hover:text-white">
                  Create Account
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-saffron-300">
              Platform
            </p>
            <ul className="mt-3 space-y-2.5 text-sm text-cream-200/85">
              <li>Customer, Restaurant, Rider &amp; Admin Portals</li>
              <li>HMAC-Verified Webhook Checkout</li>
              <li>Redis GEO &amp; Live SSE Tracking</li>
              {swaggerUrl ? (
                <li>
                  <a
                    href={swaggerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-tomato-200 transition hover:text-white"
                  >
                    OpenAPI / Swagger Docs <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </li>
              ) : null}
            </ul>
          </div>
        </div>

        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-cream-200/65 sm:px-6 lg:px-8">
            <p>© {new Date().getFullYear()} Tomato Live. Built for real-time dispatch engineering.</p>
            <p>Payments use MOCK_GATEWAY / signed webhooks — no real money charged.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
