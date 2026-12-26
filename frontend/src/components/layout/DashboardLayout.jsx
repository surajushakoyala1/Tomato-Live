import { Suspense, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bike,
  Bot,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  PlusCircle,
  Settings,
  Store,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { healthService } from '../../services/healthService';
import { ROLES, IS_API_URL_MISSING_IN_PROD } from '../../constants';
import { cn } from '../../utils';
import { Logo } from '../common/Logo';
import { StatusBadge } from '../common/StatusBadge';
import { RouteFallback } from '../common/RouteFallback';

function getNavItems(role) {
  if (role === ROLES.ADMIN) {
    return [
      { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/admin/orders', label: 'Orders', icon: Package },
      { to: '/admin/restaurants', label: 'Restaurants', icon: Store },
      { to: '/admin/riders', label: 'Riders', icon: Bike },
      { to: '/tracking', label: 'Live Tracking', icon: MapPin },
      { to: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
      { to: '/support', label: 'AI Support', icon: Bot },
      { to: '/settings', label: 'Settings', icon: Settings },
      { to: '/profile', label: 'Profile', icon: User },
    ];
  }

  if (role === ROLES.CUSTOMER) {
    return [
      { to: '/customer', label: 'Home', icon: LayoutDashboard, end: true },
      { to: '/customer/restaurants', label: 'Restaurants', icon: Store },
      { to: '/customer/orders/new', label: 'Order Now', icon: PlusCircle },
      { to: '/customer/orders', label: 'My Orders', icon: Package },
      { to: '/tracking', label: 'Live Tracking', icon: MapPin },
      { to: '/support', label: 'AI Support', icon: Bot },
      { to: '/profile', label: 'Profile', icon: User },
    ];
  }

  if (role === ROLES.RESTAURANT) {
    return [
      { to: '/restaurant', label: 'Kitchen', icon: LayoutDashboard, end: true },
      { to: '/restaurant/orders', label: 'Orders', icon: Package },
      { to: '/profile', label: 'Profile', icon: User },
    ];
  }

  if (role === ROLES.RIDER) {
    return [
      { to: '/rider', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/rider/offers', label: 'Delivery Offers', icon: Activity },
      { to: '/rider/location', label: 'Location Sharing', icon: MapPin },
      { to: '/profile', label: 'Profile', icon: User },
    ];
  }

  return [{ to: '/profile', label: 'Profile', icon: User }];
}

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const navItems = getNavItems(user?.role);

  const {
    data: health,
    isError: healthError,
    isLoading: healthLoading,
  } = useQuery({
    queryKey: ['backend-health'],
    queryFn: ({ signal }) => healthService.getHealth({ signal }),
    refetchInterval: 30_000,
    retry: 1,
  });

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const healthStatus = healthLoading
    ? 'CHECKING'
    : healthError
      ? 'DOWN'
      : health?.payload?.status === 'ok'
        ? 'OK'
        : 'DEGRADED';

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 items-center justify-between border-b border-cream-200/80 px-5">
        <Logo />
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-xl p-1.5 text-ink-500 hover:bg-cream-100 lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5" aria-label="Primary navigation">
        <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-ink-400">
          Workspace
        </p>
        {navItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150',
                isActive
                  ? 'bg-gradient-to-r from-tomato-50 to-saffron-50 font-semibold text-tomato-700 ring-1 ring-inset ring-tomato-200/80'
                  : 'text-ink-600 hover:bg-cream-100/80 hover:text-ink-900'
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-cream-200/80 p-3">
        <div className="mb-2 flex items-center gap-3 rounded-2xl bg-cream-50 px-3 py-2.5 ring-1 ring-cream-200/80">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-tomato-500 to-orange-500 text-xs font-bold text-white shadow-sm">
            {user?.name?.charAt(0)?.toUpperCase() || 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-ink-900">{user?.name || 'User'}</p>
            <p className="truncate text-[11px] font-medium text-ink-500">{user?.role}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2 text-sm font-medium text-ink-600 transition hover:bg-rose-50 hover:text-rose-700"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-cream-50">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-cream-200 lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-ink-900/45 backdrop-blur-[2px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] shadow-elevated">{sidebarContent}</aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-cream-200/90 bg-cream-50/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-xl p-2 text-ink-700 hover:bg-cream-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="lg:hidden">
              <Logo compact />
            </div>
            <div className="hidden lg:block">
              <p className="text-xs font-medium text-ink-500">
                Handcrafted kitchens • Real-time dispatch &amp; tracking
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 rounded-full border border-cream-200 bg-white px-3 py-1 text-xs shadow-sm sm:flex">
              <span className="font-medium text-ink-500">API</span>
              <StatusBadge status={healthStatus} dot />
            </div>
            <StatusBadge status={user?.role} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          {IS_API_URL_MISSING_IN_PROD ? (
            <div
              role="alert"
              className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
            >
              <strong>Configuration error:</strong>{' '}
              <code className="font-mono">VITE_API_BASE_URL</code> was missing when this production
              frontend was built. Configure it in Vercel and redeploy.
            </div>
          ) : null}
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
