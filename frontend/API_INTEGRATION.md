# Backend API Integration Matrix

All requests target `VITE_API_BASE_URL` (default `http://localhost:5000`).

## Integrated Live Endpoints

| Method | Endpoint | Frontend Service | Used By |
| --- | --- | --- | --- |
| `GET` | `/api/health` | `healthService.getHealth` | Topbar health pill, Admin Dashboard, Settings |
| `POST` | `/api/auth/register` | `authService.register` | RegisterPage |
| `POST` | `/api/auth/login` | `authService.login` | LoginPage |
| `GET` | `/api/auth/me` | `authService.me` | AuthContext hydration, ProfilePage |
| `POST` | `/api/orders` | `orderService.createOrder` | CreateOrderPage (sends `Idempotency-Key`) |
| `GET` | `/api/orders/:id` | `orderService.getOrderById` | OrderDetails, MyOrders, Admin, Restaurant, Rider, Tracking |
| `POST` | `/api/orders/:id/status` | `orderService.updateOrderStatus` | OrderDetails, RestaurantDashboard, RiderDashboard |
| `GET` | `/api/orders/:id/track` | `useOrderTracking` (fetch SSE) | LiveTrackingPage |
| `POST` | `/api/riders/:id/location` | `riderService.updateLocation` | RiderLocationPanel (every 5s via browser geolocation) |
| `GET` | `/api/riders/:id/offers` | `riderService.getOffers` | RiderDashboardPage (polls every 5s) |
| `POST` | `/api/riders/:id/offers/:offerId/accept` | `riderService.acceptOffer` | RiderDashboardPage |
| `POST` | `/api/riders/:id/offers/:offerId/reject` | `riderService.rejectOffer` | RiderDashboardPage |
| `POST` | `/api/support/ask` | `supportService.ask` | SupportChatPage |

## Intentionally Not Called from Frontend
- `POST /api/payments/webhook` — server-to-server HMAC-SHA256 webhook only.
- `POST /api/eval/actors` — automated evaluation hook (disabled unless `ENABLE_EVAL_ENDPOINT=true`).

## Backend Endpoints Not Yet Implemented (Honest UI Unavailable States)

The frontend does **not** mock these responses. Pages display a `BackendGapNotice` explaining which endpoint would enable full database-wide listings:
- `GET /api/restaurants` / `POST /api/restaurants`
- `GET /api/orders` (global admin / customer history listing)
- `GET /api/restaurants/:id/orders`
- `GET /api/riders` (fleet online status & capacity listing)
- `GET /api/admin/metrics` (global analytics & BullMQ queue metrics)
- Optional `expiresAt` field on `GET /api/riders/:id/offers` (currently strictly `{ offers: [{ offer_id, order_id }] }` per assessment contract)

## SSE Event Contracts Consumed

| Event | Key Payload Fields |
| --- | --- |
| `order.status` | `{ orderId, status, previousStatus?, paymentStatus?, updatedAt }` |
| `rider.assigned` | `{ orderId, riderId, assignedAt }` |
| `rider.location` | `{ orderId, riderId, lat, lng, heading?, speed?, etaMinutes?, approximate?, isOnline?, updatedAt }` |
| `delivery.eta` | `{ orderId, etaMinutes, straightLineDistanceKm, estimatedDistanceKm, roadFactor, speedKmh, method, approximate, updatedAt }` |
