import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { ROLES } from './constants';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { FullScreenFallback } from './components/common/RouteFallback';

const PublicLayout = lazy(() =>
  import('./components/layout/PublicLayout').then((m) => ({ default: m.PublicLayout }))
);
const HomePage = lazy(() =>
  import('./pages/public/HomePage').then((m) => ({ default: m.HomePage }))
);
const DashboardLayout = lazy(() =>
  import('./components/layout/DashboardLayout').then((m) => ({ default: m.DashboardLayout }))
);
const LoginPage = lazy(() =>
  import('./pages/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import('./pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/auth/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const AccessDeniedPage = lazy(() =>
  import('./pages/errors/AccessDeniedPage').then((m) => ({ default: m.AccessDeniedPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/errors/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const AdminOrdersPage = lazy(() =>
  import('./pages/admin/AdminOrdersPage').then((m) => ({ default: m.AdminOrdersPage }))
);
const AdminRestaurantsPage = lazy(() =>
  import('./pages/admin/AdminPlaceholderPages').then((m) => ({
    default: m.AdminRestaurantsPage,
  }))
);
const AdminRidersPage = lazy(() =>
  import('./pages/admin/AdminPlaceholderPages').then((m) => ({
    default: m.AdminRidersPage,
  }))
);
const AdminAnalyticsPage = lazy(() =>
  import('./pages/admin/AdminPlaceholderPages').then((m) => ({
    default: m.AdminAnalyticsPage,
  }))
);
const SettingsPage = lazy(() =>
  import('./pages/admin/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const CustomerDashboardPage = lazy(() =>
  import('./pages/customer/CustomerDashboardPage').then((m) => ({
    default: m.CustomerDashboardPage,
  }))
);
const RestaurantsPage = lazy(() =>
  import('./pages/customer/RestaurantsPage').then((m) => ({ default: m.RestaurantsPage }))
);
const RestaurantMenuPage = lazy(() =>
  import('./pages/customer/RestaurantMenuPage').then((m) => ({ default: m.RestaurantMenuPage }))
);
const CreateOrderPage = lazy(() =>
  import('./pages/customer/CreateOrderPage').then((m) => ({ default: m.CreateOrderPage }))
);
const MyOrdersPage = lazy(() =>
  import('./pages/customer/MyOrdersPage').then((m) => ({ default: m.MyOrdersPage }))
);
const OrderDetailsPage = lazy(() =>
  import('./pages/customer/OrderDetailsPage').then((m) => ({ default: m.OrderDetailsPage }))
);
const PaymentCheckoutPage = lazy(() =>
  import('./pages/customer/PaymentCheckoutPage').then((m) => ({ default: m.PaymentCheckoutPage }))
);
const RestaurantDashboardPage = lazy(() =>
  import('./pages/restaurant/RestaurantDashboardPage').then((m) => ({
    default: m.RestaurantDashboardPage,
  }))
);
const RiderDashboardPage = lazy(() =>
  import('./pages/rider/RiderDashboardPage').then((m) => ({ default: m.RiderDashboardPage }))
);
const LiveTrackingPage = lazy(() =>
  import('./pages/tracking/LiveTrackingPage').then((m) => ({ default: m.LiveTrackingPage }))
);
const SupportChatPage = lazy(() =>
  import('./pages/support/SupportChatPage').then((m) => ({ default: m.SupportChatPage }))
);

export default function App() {
  return (
    <Suspense fallback={<FullScreenFallback />}>
      <Routes>
        {/* Public storefront & browsing */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route
            path="/restaurants"
            element={<RestaurantsPage basePath="/restaurants" publicMode />}
          />
          <Route
            path="/restaurants/:id"
            element={<RestaurantMenuPage listPath="/restaurants" publicMode />}
          />
        </Route>

        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/access-denied" element={<AccessDeniedPage />} />

        {/* Authenticated shell */}
        <Route element={<ProtectedRoute />}>
          <Route element={<DashboardLayout />}>
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/orders/:id" element={<OrderDetailsPage />} />

            {/* Admin routes */}
            <Route element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]} />}>
              <Route path="/admin" element={<AdminDashboardPage />} />
              <Route path="/admin/orders" element={<AdminOrdersPage />} />
              <Route path="/admin/restaurants" element={<AdminRestaurantsPage />} />
              <Route path="/admin/riders" element={<AdminRidersPage />} />
              <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>

            {/* Customer routes */}
            <Route element={<ProtectedRoute allowedRoles={[ROLES.CUSTOMER]} />}>
              <Route path="/customer" element={<CustomerDashboardPage />} />
              <Route path="/customer/restaurants" element={<RestaurantsPage />} />
              <Route path="/customer/restaurants/:id" element={<RestaurantMenuPage />} />
              <Route path="/customer/orders" element={<MyOrdersPage />} />
              <Route path="/customer/orders/new" element={<RestaurantsPage />} />
              <Route path="/customer/orders/manual" element={<CreateOrderPage />} />
              <Route path="/orders/:id/pay" element={<PaymentCheckoutPage />} />
            </Route>

            {/* Shared Customer + Admin tracking & AI support */}
            <Route element={<ProtectedRoute allowedRoles={[ROLES.CUSTOMER, ROLES.ADMIN]} />}>
              <Route path="/tracking" element={<LiveTrackingPage />} />
              <Route path="/tracking/:orderId" element={<LiveTrackingPage />} />
              <Route path="/support" element={<SupportChatPage />} />
            </Route>

            {/* Restaurant routes */}
            <Route element={<ProtectedRoute allowedRoles={[ROLES.RESTAURANT]} />}>
              <Route path="/restaurant" element={<RestaurantDashboardPage />} />
              <Route path="/restaurant/orders" element={<RestaurantDashboardPage />} />
            </Route>

            {/* Rider routes */}
            <Route element={<ProtectedRoute allowedRoles={[ROLES.RIDER]} />}>
              <Route path="/rider" element={<RiderDashboardPage section="all" />} />
              <Route path="/rider/offers" element={<RiderDashboardPage section="offers" />} />
              <Route path="/rider/location" element={<RiderDashboardPage section="location" />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
