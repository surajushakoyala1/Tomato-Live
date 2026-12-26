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
      { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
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
      { to: '/customer', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/customer/restaurants', label: 'Restaurants', icon: Store },
      { to: '/customer/orders/new', label: 'Create Order', icon: PlusCircle },
      { to: '/customer/orders', label: 'My Orders', icon: Package },
      { to: '/tracking', label: 'Live Tracking', icon: MapPin },
      { to: '/support', label: 'AI Support', icon: Bot },
      { to: '/profile', label: 'Profile', icon: User },
    ];
  }

  if (role === ROLES.RESTAURANT) {
    return [
      { to: '/restaurant', label: 'Dashboard', icon: LayoutDashboard, end: true },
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

  const { data: health, isError: healthError, isLoading: healthLoading } = useQuery({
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
      <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
        <Logo />
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
        {navItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                isActive
                  ? 'bg-tomato-50 text-tomato-700 ring-1 ring-inset ring-tomato-200/80'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-slate-100 p-3">
        <div className="mb-2 flex items-center gap-2.5 rounded-lg bg-slate-50 px-3 py-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tomato-100 text-xs font-bold text-tomato-700">
            {user?.name?.charAt(0)?.toUpperCase() || 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-900">{user?.name || 'User'}</p>
            <p className="truncate text-[11px] text-slate-500">{user?.role}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-rose-50 hover:text-rose-700"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] shadow-xl">{sidebarContent}</aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:block">
              <p className="text-xs font-medium text-slate-500">Tomato Live Operations Platform</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs sm:flex">
              <span className="text-slate-500">API</span>
              <StatusBadge status={healthStatus} dot />
            </div>
            <StatusBadge status={user?.role} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {IS_API_URL_MISSING_IN_PROD ? (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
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
