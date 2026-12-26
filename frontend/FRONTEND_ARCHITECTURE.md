# Frontend Architecture

## Directory Structure

```text
frontend/src/
  components/
    common/       # Button, Card, StatusBadge, BackendGapNotice, EmptyState, Skeleton, ConfirmDialog, Logo
    layout/       # DashboardLayout (role-based sidebar, mobile drawer, live API health pill)
    maps/         # DeliveryMap (React Leaflet + OpenStreetMap + custom SVG pins)
    orders/       # OrderStepper, OrderLookupCard
  context/        # AuthContext (JWT session hydration & role-aware helpers)
  hooks/          # useOrderTracking (fetch-based SSE), useSessionOrders
  pages/
    auth/         # LoginPage, RegisterPage, ProfilePage
    admin/        # AdminDashboardPage, AdminOrdersPage, AdminPlaceholderPages, SettingsPage
    customer/     # CustomerDashboardPage, CreateOrderPage, MyOrdersPage, OrderDetailsPage
    restaurant/   # RestaurantDashboardPage
    rider/        # RiderDashboardPage, RiderLocationPanel
    tracking/     # LiveTrackingPage
    support/      # SupportChatPage
    errors/       # AccessDeniedPage, NotFoundPage
  routes/         # ProtectedRoute (auth & role gate)
  services/       # api.js (Axios + interceptors), authService, orderService, riderService, restaurantService, supportService, healthService
  styles/         # Tailwind entry CSS + Leaflet overrides
  utils/          # Formatting, error helpers, idempotency key generator, sessionStorage wrapper
  constants/      # Roles, status enums, API_BASE_URL, intervals
  App.jsx         # Role-scoped route tree
  main.jsx        # QueryClient, BrowserRouter, AuthProvider, Toaster
```

## Role-Based Navigation

| Role | Default Route | Visible Navigation |
| --- | --- | --- |
| `ADMIN` | `/admin` | Dashboard, Orders, Restaurants, Riders, Live Tracking, Analytics, AI Support, Settings, Profile |
| `CUSTOMER` | `/customer` | Dashboard, Create Order, My Orders, Live Tracking, AI Support, Profile |
| `RESTAURANT` | `/restaurant` | Dashboard, Orders, Profile |
| `RIDER` | `/rider` | Dashboard, Delivery Offers, Location Sharing, Profile |

Frontend route guards are strictly for UX; authorization is enforced by the backend on every request.

## Real-Time SSE Architecture (`useOrderTracking`)

Native browser `EventSource` cannot attach custom `Authorization` headers. Instead, `useOrderTracking` uses:
- `fetch()` with `Accept: text/event-stream` and `Authorization: Bearer <token>`
- `ReadableStream` chunk parser buffering `\n\n`-delimited SSE frames
- Automatic `Last-Event-ID` header on reconnect with exponential backoff (capped at 15s)
- Heartbeat comment tracking (`: heartbeat <ts>`)
- Permanent failure short-circuit (`401` / `403` / `404` do not spin-retry)
- `AbortController` cleanup on unmount or `orderId` change
