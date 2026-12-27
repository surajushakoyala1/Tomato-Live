# Tomato Live – Real-Time Food Order Dispatch & Rider Tracking System

Full-stack real-time food delivery dispatch and tracking platform featuring a **Node.js / Express modular monolith** (with in-process or standalone BullMQ background workers) and a **React / Vite** role-based web frontend.

---

## 1. Overview

Tomato Live implements the complete operational workflow of a food delivery dispatch engine:

- Public homepage (`/`) and unauthenticated guest restaurant/menu browsing (`/restaurants`, `/restaurants/:id`).
- Server-priced, idempotent order placement with automatic redirect to checkout when payment is required.
- HMAC-SHA256 verified, transactional payment webhooks and feature-flagged `MOCK_GATEWAY` assessment checkout (**simulation only — no real money is charged; no real payment gateway is integrated**).
- High-frequency rider GPS ingestion via Redis GEO with an atomic Lua stale-timestamp guard and 60-second offline detection.
- Concurrency-safe asynchronous dispatch powered by BullMQ, Redis distributed locks, MongoDB transactions, partial unique indexes, and automatic `READY`-order recovery.
- Real-time Server-Sent Events (SSE) tracking over Redis Pub/Sub (with automatic subscriber reset and in-process `broadcastLocal` fallback), heartbeat watchdog, capped exponential-backoff reconnection, terminal-state stream close, and approximate Haversine ETA.
- Evidence-grounded Gemini AI customer support with controlled backend tool calling and deterministic fallback.

---

## 2. Live Deployment Links

| Resource              | URL                                                  |
| --------------------- | ---------------------------------------------------- |
| **Frontend (UI)**     | https://tomato-live-gamma.vercel.app/                |
| **Backend API**       | https://tomato-live-api-qed2.onrender.com            |
| **Health Check**      | https://tomato-live-api-qed2.onrender.com/api/health |
| **Swagger / OpenAPI** | https://tomato-live-api-qed2.onrender.com/docs       |
| **OpenAPI JSON**      | https://tomato-live-api-qed2.onrender.com/docs.json  |
| **GitHub Repo**       | https://github.com/surajushakoyala1/Tomato-Live      |

> **Note:** The Render Free service sleeps when idle (expect ~15–30s cold start on the first request). `POST /api/eval/actors` is disabled (`404`) by default in production.

---

## 3. Problem Statement & Objectives

Food delivery backends break under concurrency when naive designs permit:

- Duplicate orders from retried requests or client-tampered totals.
- Forged, replayed, or amount-mismatched payment webhooks accepting unpaid orders.
- Double-assigned orders or riders exceeding delivery capacity under race conditions.
- Stale/out-of-order GPS pings overwriting newer positions or overloading MongoDB.
- Dispatch blocking restaurant HTTP responses or stalling permanently on transient queue failures.
- AI chatbots inventing order status, rider coordinates, or ETAs.

**Objectives:** Enforce ACID/index-backed invariants for every critical transition, decouple dispatch via BullMQ, minimize Redis write overhead on free-tier hosting, and provide honest, role-scoped dashboards for all user personas.

---

## 4. Key Features by Role

| Role           | Capabilities                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Guest**      | Visit the public homepage (`/`), search restaurants, browse active kitchens (`/restaurants`) and live menus (`/restaurants/:id`), and explore a cart freely without signing in. Authentication and the `CUSTOMER` role are required before checkout (`POST /api/orders`), payment, tracking, or dashboards (safe same-origin `?next=` redirect on `/login` and `/register`).                          |
| **Customer**   | Register/login, browse active restaurants & menus, manage cart (prices stripped before submit), place idempotent orders (auto-redirected to `/orders/:id/pay` when payment is required), complete simulated `MOCK_GATEWAY` checkout when `ENABLE_MOCK_PAYMENT_DEMO=true`, view paginated order history (`GET /api/orders`), cancel `PLACED` orders, live SSE map tracking, and ask Gemini AI support. |
| **Restaurant** | Auto-load owned restaurants (`GET /api/restaurants/mine`), monitor incoming orders (`GET /api/restaurants/:id/orders`) with status counts & 15s polling, accept `PAID` orders (`409 PAYMENT_REQUIRED` if unpaid), mark orders `READY` (triggering async dispatch), and cancel eligible orders.                                                                                                        |
| **Rider**      | Auto-provisioned `RiderProfile` capacity on registration, toggle live browser GPS sharing (5s pings to Redis GEO), poll `GET /api/riders/:id/offers`, accept/reject offers atomically (`409 OFFER_EXPIRED` on late accept), view assigned deliveries, and mark `PICKED_UP` / `DELIVERED`.                                                                                                             |
| **Admin**      | Live infrastructure health (`/api/health`), platform-wide order history & lookup (`GET /api/orders`), status distribution chart from real fetched orders, order inspection/transitions, SSE tracking, and AI support diagnostics. _(Dedicated fleet/analytics endpoints are not yet exposed; placeholder pages remain clearly labeled.)_                                                              |

---

## 5. Technology Stack

| Layer                    | Technology                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Backend Runtime**      | Node.js `>= 20` (ES Modules)                                                                                                                                             |
| **API Framework**        | Express.js `4.x`                                                                                                                                                         |
| **Database**             | MongoDB Atlas + Mongoose `8.x` (replica-set transactions & partial unique indexes)                                                                                       |
| **Cache / GEO / PubSub** | Redis (`ioredis`) — Redis Cloud (`noeviction` policy verified)                                                                                                           |
| **Queues / Workers**     | BullMQ `6.x`                                                                                                                                                             |
| **Auth & Security**      | JWT (`jsonwebtoken`), `bcrypt`, `helmet`, `cors`, HMAC-SHA256 (`crypto.timingSafeEqual`)                                                                                 |
| **Validation**           | Zod `3.x`                                                                                                                                                                |
| **Realtime**             | Server-Sent Events (SSE) over Redis Pub/Sub (`PSUBSCRIBE tracking:order:*`)                                                                                              |
| **AI Support**           | Google Gemini API (`@google/genai`, `gemini-3.5-flash-lite`) with controlled tool calling                                                                                |
| **API Docs**             | Swagger UI + OpenAPI `3.0.3` (`swagger-ui-express`)                                                                                                                      |
| **Logging**              | Pino + `pino-http` (sensitive header redaction; `pino-pretty` used only in development)                                                                                  |
| **Frontend**             | React 18, Vite 6, Tailwind CSS 3, React Router 6, Axios, TanStack Query 5, React Hook Form, Zod, Leaflet / React Leaflet (OpenStreetMap), Recharts, Lucide React, Sonner |
| **Testing & Quality**    | Jest 29, Supertest, Node `node --test` (frontend), ESLint 9, Prettier                                                                                                    |

---

## 6. System Architecture

Tomato Live is a **modular monolith** with background workers that can run **in-process** (current Render Free deployment via `RUN_WORKERS_IN_PROCESS=true`) or **as standalone processes**.

```mermaid
flowchart LR
  UI["React / Vite Frontend (Vercel)"] -->|"REST + Bearer JWT"| API["Express API Server"]
  UI -->|"fetch SSE stream"| API
  Webhook["Mock Payment / Evaluator"] -->|"HMAC-SHA256 raw body"| API

  API -->|"Transactions & Indexes"| Mongo[("MongoDB Atlas")]
  API -->|"Atomic Lua GEO / Pub-Sub"| Redis[("Redis Cloud")]
  API -->|"Enqueue READY job"| BullMQ["BullMQ Queues"]

  BullMQ --> DispatchW["dispatch.worker.js"]
  BullMQ --> ExpiryW["offerExpiry.worker.js"]
  DispatchW -->|"Lock + Offer + Recovery Sweep"| Mongo
  DispatchW --> Redis
  ExpiryW --> Mongo
  ExpiryW --> BullMQ

  PresenceW["riderPresence.worker.js"] -->|"Atomic Lua Offline Sweep"| Redis
  Redis -->|"PSUBSCRIBE tracking:order:*"| API
  API -->|"Controlled Tool Calling"| Gemini["Gemini API"]
```

Additional references: [ARCHITECTURE.md](ARCHITECTURE.md), [docs/architecture.md](docs/architecture.md), and [docs/database-schema.md](docs/database-schema.md).

---

## 7. Project Folder Structure

```text
Tomato-live/
  src/
    config/         # env.js, db.js, redis.js, logger.js, openapi.js
    middleware/     # auth.js, validate.js, requestId.js, httpLogger.js, notFound.js, errorHandler.js
    modules/
      auth/         # User model, bcrypt/JWT auth & RBAC
      dispatch/     # DispatchOffer model, atomic dispatch engine & READY recovery sweep
      eval/         # Feature-flagged POST /api/eval/actors
      health/       # GET /api/health
      orders/       # Order, OrderEvent, IdempotencyRecord, state machine & listOrders
      payments/     # Payment, PaymentSession, WebhookEvent & HMAC-SHA256 verification
      restaurants/  # Restaurant model, catalog, menu, mine & incoming orders feed
      riders/       # RiderProfile capacity model & Redis GEO atomic location service
      support/      # Gemini tool calling & deterministic delay classifier
      tracking/     # Haversine ETA service & SSE tracking controller/service
    queues/         # BullMQ queue producers (dispatch.queue.js)
    realtime/       # Redis Pub/Sub SSE gateway (trackingGateway.js)
    utils/          # ApiError, ApiResponse, asyncHandler, metrics
    workers/        # dispatch.worker.js, offerExpiry.worker.js, riderPresence.worker.js
    app.js          # Express factory (raw body bypass for webhook, CORS allowlist, Swagger)
    server.js       # Combined API + optional in-process worker bootstrap & graceful shutdown
  frontend/
    src/
      components/   # common, layout, orders, maps, charts, tracking, chatbot
      constants/    # roles, statuses, API base URL resolver
      context/      # AuthContext
      hooks/        # useAuth, useOrderTracking, useSessionOrders
      pages/        # public, auth, admin, customer, restaurant, rider, tracking, support, errors
      routes/       # ProtectedRoute (RBAC)
      services/     # api, auth, health, order, payment, restaurant, rider, support
      utils/        # apiConfig, cart, orderHistory, paymentFlow, publicBrowse, restaurantOrders, riderOffers, storage, trackingState
    tests/          # Node built-in unit tests (34 tests)
    vercel.json     # SPA rewrite fallback
  scripts/
    seed-restaurants.js   # Dev-only restaurant/menu seed (refuses production)
    simulate-delivery.js  # In-memory concurrency & load simulator
    simulate-payment.js   # Dev-only loopback HMAC payment webhook simulator
    verify-connections.js # Live MongoDB & Redis connectivity probe
  docs/
    architecture.md
    database-schema.md
  tests/            # 15 Jest + Supertest suites (150 tests)
  Dockerfile
  Procfile
  render.yaml       # Single Render Free Docker web service blueprint
```

---

## 8. Local Installation & Setup

### Backend

```bash
git clone https://github.com/surajushakoyala1/Tomato-Live.git
cd Tomato-Live
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
```

Fill in `.env` (never commit it), verify database/Redis connectivity, optionally seed sample restaurants (development only), and start the server:

```bash
npm run verify:connections
npm run seed:restaurants                                  # dev-only default owner
npm run seed:restaurants -- --owner-email=<rest-email>    # link to your RESTAURANT user
npm run dev                                               # starts API + in-process workers
```

### Frontend

```bash
cd frontend
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
npm run dev            # http://localhost:5173
```

Set `VITE_API_BASE_URL=http://localhost:5000` in `frontend/.env`.

---

## 9. Environment Variables

Never commit real secrets. Only variable names and safe placeholders are listed below.

### Backend (`.env` / Render Dashboard)

| Variable                   | Required | Default                 | Description                                                                                                                   |
| -------------------------- | -------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                     | No       | `5000`                  | HTTP server port (`1–65535`).                                                                                                 |
| `NODE_ENV`                 | No       | `development`           | `development`, `test`, or `production`.                                                                                       |
| `MONGODB_URI`              | Yes      | —                       | MongoDB Atlas replica-set URI (`mongodb+srv://<user>:<password>@<host>/<db>`).                                                |
| `REDIS_URL`                | Yes      | —                       | Redis connection URL (`redis://` or `rediss://`).                                                                             |
| `JWT_SECRET`               | Yes      | —                       | Strong random signing secret (`>= 16` chars; 32+ bytes recommended).                                                          |
| `JWT_EXPIRES_IN`           | No       | `1d`                    | Access token TTL.                                                                                                             |
| `WEBHOOK_SECRET`           | Yes      | `<your-webhook-secret>` | HMAC-SHA256 webhook verification secret (`sync: false` on Render).                                                            |
| `GEMINI_API_KEY`           | No       | `""`                    | Google Gemini API key; deterministic fallback activates if absent or failing.                                                 |
| `RUN_WORKERS_IN_PROCESS`   | No       | `true`                  | Runs dispatch, offer-expiry, and rider-presence workers inside `src/server.js`.                                               |
| `CORS_ORIGIN`              | No       | `""`                    | Comma-separated allowed browser origins (blocks cross-origin browser requests if empty in production).                        |
| `ENABLE_EVAL_ENDPOINT`     | No       | `false`                 | Feature flag for `POST /api/eval/actors`. **Must remain `false` outside the authorized grading window.**                      |
| `ENABLE_MOCK_PAYMENT_DEMO` | No       | `false`                 | Feature flag for `/api/payments/sessions*` mock checkout (**assessment simulation only; disabled by default in production**). |

### Frontend (`frontend/.env` / Vercel Dashboard)

| Variable            | Required | Example                 | Description                                                                                            |
| ------------------- | -------- | ----------------------- | ------------------------------------------------------------------------------------------------------ |
| `VITE_API_BASE_URL` | Yes      | `http://localhost:5000` | Backend base URL baked at build time. In production builds, silent fallback to `localhost` is refused. |

---

## 10. API Reference

Interactive documentation is served at **`/docs`** (raw OpenAPI `3.0.3` spec at **`/docs.json`**).

| Group       | Method | Path                                         | Auth / Guard                                    | Summary                                                                                                            |
| ----------- | ------ | -------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Root        | `GET`  | `/`                                          | Public                                          | Service metadata JSON (`success`, `service`, `status`, `health`, `docs`, `openapi`)                                |
| Health      | `GET`  | `/api/health`                                | Public                                          | App, MongoDB, and Redis health statuses + latencies                                                                |
| Auth        | `POST` | `/api/auth/register`                         | Public                                          | Register `CUSTOMER`, `RESTAURANT`, or `RIDER` (auto-creates `RiderProfile`)                                        |
| Auth        | `POST` | `/api/auth/login`                            | Public                                          | Issue JWT access token                                                                                             |
| Auth        | `GET`  | `/api/auth/me`                               | Bearer JWT                                      | Current authenticated user profile (no password hash)                                                              |
| Restaurants | `GET`  | `/api/restaurants`                           | Public                                          | Paginated active restaurant catalog with search (hides `ownerId`)                                                  |
| Restaurants | `GET`  | `/api/restaurants/mine`                      | `RESTAURANT` / `ADMIN`                          | Restaurants owned by caller (or all for `ADMIN`)                                                                   |
| Restaurants | `GET`  | `/api/restaurants/:id/menu`                  | Public                                          | Menu items for an active restaurant (`availableOnly` optional)                                                     |
| Restaurants | `GET`  | `/api/restaurants/:id/orders`                | Owning `RESTAURANT` / `ADMIN`                   | Paginated incoming orders, status counts, minimal customer name only                                               |
| Orders      | `GET`  | `/api/orders`                                | Bearer JWT (role-scoped)                        | Paginated newest-first order history (`page`, `limit <= 50`, `status`); spoofed ownership query params are ignored |
| Orders      | `POST` | `/api/orders`                                | `CUSTOMER` + `Idempotency-Key`                  | Server-priced idempotent order creation                                                                            |
| Orders      | `GET`  | `/api/orders/:id`                            | Participant / `ADMIN`                           | Single order JSON (`id`, `status`, `total`, ...)                                                                   |
| Orders      | `POST` | `/api/orders/:id/status`                     | Role + ownership                                | Legal lifecycle transitions & cancellations; `READY` enqueues dispatch                                             |
| Tracking    | `GET`  | `/api/orders/:id/track`                      | Owning `CUSTOMER` / `ADMIN`                     | SSE live tracking stream (`order.status`, `rider.assigned`, `rider.location`, `delivery.eta`)                      |
| Payments    | `POST` | `/api/payments/webhook`                      | `X-Signature` HMAC-SHA256                       | Raw-body verified, transactional, idempotent mock payment webhook                                                  |
| Payments    | `POST` | `/api/payments/sessions`                     | `ENABLE_MOCK_PAYMENT_DEMO=true` + `CUSTOMER`    | Creates 15-min server-priced `MOCK_GATEWAY` `PaymentSession` (`404` when flag is `false`)                          |
| Payments    | `GET`  | `/api/payments/sessions/:sessionId`          | `ENABLE_MOCK_PAYMENT_DEMO=true` + owner/`ADMIN` | Returns session status, amount, and expiry (`404` when flag is `false`)                                            |
| Payments    | `POST` | `/api/payments/sessions/:sessionId/complete` | `ENABLE_MOCK_PAYMENT_DEMO=true` + `CUSTOMER`    | Simulates `succeeded`/`failed` through the signed HMAC webhook pipeline (`404` when flag is `false`)               |
| Riders      | `POST` | `/api/riders/:id/location`                   | `RIDER` (self only)                             | Atomic Lua Redis GEO GPS update                                                                                    |
| Riders      | `GET`  | `/api/riders/:id/offers`                     | `RIDER` (self only)                             | Exact contract: `{ "offers": [{ "offer_id": "...", "order_id": "..." }] }`                                         |
| Riders      | `POST` | `/api/riders/:id/offers/:offerId/accept`     | `RIDER` (self only)                             | Atomic offer acceptance & capacity reservation (`409 OFFER_EXPIRED` if late)                                       |
| Riders      | `POST` | `/api/riders/:id/offers/:offerId/reject`     | `RIDER` (self only)                             | Rejects offer & re-enqueues dispatch for next eligible rider                                                       |
| Support     | `POST` | `/api/support/ask`                           | Owning `CUSTOMER` / `ADMIN`                     | Grounded Gemini AI support with backend tool calling                                                               |
| Evaluation  | `POST` | `/api/eval/actors`                           | `ENABLE_EVAL_ENDPOINT=true`                     | Provisions evaluation actors; returns `404` when disabled                                                          |

All error responses share one consistent structure:

```json
{
  "success": false,
  "message": "Unauthorized",
  "code": "UNAUTHORIZED"
}
```

---

## 11. Order Lifecycle & Dispatch Workflow

Legal state transitions enforced by [orderStateMachine.js](src/modules/orders/orderStateMachine.js):

```text
PLACED -> ACCEPTED -> READY -> PICKED_UP -> DELIVERED
```

- **Payment gate:** Restaurant acceptance (`PLACED -> ACCEPTED`) returns `409 PAYMENT_REQUIRED` unless `paymentStatus === 'PAID'`.
- **Cancellation rules:** `CUSTOMER` can cancel only their own `PLACED` orders; `RESTAURANT` can cancel owned `PLACED` or `ACCEPTED` orders; `ADMIN` can cancel `PLACED`, `ACCEPTED`, or `READY` orders. `PICKED_UP`, `DELIVERED`, and `CANCELLED` cannot be cancelled.
- **Audit trail:** Every state change writes an `OrderEvent` with previous status, new status, actor, timestamp, and metadata.
- **Order idempotency:** Unique `{ customerId, key }` on `IdempotencyRecord` + canonical SHA-256 payload hash. Same key + same payload replays the original response (`X-Idempotent-Replay: true`); same key + different payload returns `409 IDEMPOTENCY_KEY_CONFLICT`.

---

## 12. Redis GEO, BullMQ, Capacity Enforcement & `READY` Recovery

When an order transitions to `READY`, dispatch **never** runs inside the HTTP request. It enqueues a BullMQ job on `order-dispatch` (`attempts: 3`, exponential backoff, hyphenated deterministic `jobId`).

1. **Per-order lock:** `SET dispatch:order:lock:<orderId> <token> PX 10000 NX` with Lua token-checked release.
2. **Eligibility filtering:** `GEOSEARCH ... ASC` fetches nearby `ONLINE` riders (excluding silent `> 60s` riders immediately), excludes riders already offered this order, and checks durable `RiderProfile` (`isAvailable !== false && activeOrders < capacity`).
3. **Radius expansion & retries:** Expands `3 -> 5 -> 10 -> 15 -> 25 km` with backoff `5s -> 10s -> 20s -> 30s` (max `5` attempts).
4. **Atomic assignment & invariants:**
   - Partial unique indexes on `DispatchOffer`: `uniq_pending_offer_per_order`, `uniq_accepted_offer_per_order`, and unique `{ orderId, riderId }`.
   - Acceptance transaction atomically claims the `PENDING` non-expired offer, reserves rider capacity via `$expr: { $lt: ['$activeOrders', '$capacity'] }`, and assigns the `READY` unassigned order. Any failure rolls back cleanly.
   - `DELIVERED` and `CANCELLED` transitions atomically decrement `activeOrders` and cancel pending offers.
5. **30s offer expiry:** BullMQ delayed `offer-expiry` job (`delay: 30_000 ms`) plus a periodic DB recovery sweep (`5s` interval) in `offerExpiry.worker.js`. Late acceptance returns `409 OFFER_EXPIRED`.
6. **`READY`-order dispatch recovery:** `sweepUnassignedReadyOrders()` in `dispatch.service.js` runs on `dispatch.worker.js` startup (post-restart recovery) and every `15s` under distributed lock `dispatch:ready_recovery:lock`. Eligible orders (`status: READY`, `riderId: null`, past `15s` grace period, no active `PENDING`/`ACCEPTED` offer, and `< DISPATCH_MAX_ATTEMPTS` offers) are re-enqueued with deterministic bucketed job IDs (`rec-<60s-bucket>`) to prevent duplicates.

---

## 13. Atomic Lua GPS Updates & Out-of-Order Protection

Every `POST /api/riders/:id/location` call executes a single atomic Lua script (`UPDATE_LOCATION_IF_NEWER_LUA` in [riderLocation.service.js](src/modules/riders/riderLocation.service.js)):

- **1 round trip, 5 Redis commands (`1 ZSCORE` guard + `4` writes):** Replaces the earlier 6-command pipeline (`GEOADD`, `ZADD`, `HSET`, `DEL`, `HSET`, `EXPIRE`) with `ZSCORE` + `GEOADD` + `ZADD` + `HSET` + compact JSON `SET rider:meta:<riderId> ... EX 3600` (**−33.3% write commands per ping**).
- **Out-of-order protection:** If an existing `last_seen` score is strictly newer than the incoming timestamp, the Lua script rejects the stale write (`return 0`) and `updateLocation()` returns the preserved newer state.
- **Rolling-deploy compatibility:** `getRiderLocation()` reads JSON strings via `GET` and falls back to `HGETALL` only if a legacy Hash key returns `WRONGTYPE`.
- **60s offline detection:** `riderPresence.worker.js` runs `MARK_OFFLINE_IF_STALE_LUA` under a distributed lock so a fresh GPS ping arriving mid-sweep is never overwritten as `OFFLINE`.

| Redis Key                   | Type                 | Purpose                                                                     |
| --------------------------- | -------------------- | --------------------------------------------------------------------------- |
| `riders:locations`          | GEO                  | Active coordinates (`GEOADD lng lat riderId` / `GEOSEARCH`)                 |
| `riders:last_seen`          | Sorted Set           | Unix ms heartbeat scores                                                    |
| `riders:status`             | Hash                 | `ONLINE` / `OFFLINE` status                                                 |
| `rider:meta:<riderId>`      | String JSON (1h TTL) | `lat`, `lng`, `heading`, `speed`, `updatedAt` (legacy Hash read-compatible) |
| `riders:offline_sweep:lock` | String (`PX NX`)     | Distributed lock for offline sweep                                          |

---

## 14. SSE Live Tracking, Reconnect & Redis Fallback

`GET /api/orders/:id/track` opens a `text/event-stream; charset=utf-8` connection backed by Redis Pub/Sub (`PSUBSCRIBE tracking:order:*`).

- **Authentication & authorization:** Ownership (`CUSTOMER` owner or `ADMIN`) is verified **before** opening SSE headers. Missing, invalid, or expired JWTs are rejected immediately (e.g., `401 TOKEN_EXPIRED`) before streaming begins.
- **Fetch-based streaming:** The frontend uses `fetch()` with an `Authorization: Bearer <JWT>` header (never putting long-lived JWTs in URL query strings).
- **Proxy-safe headers & sockets:** Sets `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, and `X-Accel-Buffering: no`, disables idle socket timeout (`setTimeout(0)`), and enables TCP keep-alive (`15s`) and `setNoDelay(true)`.
- **Events & terminal close:** Emits `order.status`, `rider.assigned`, `rider.location` (with `isOnline`), and `delivery.eta`. Streams close cleanly once an order reaches `DELIVERED` or `CANCELLED` (both after initial snapshot and on live transition), and the frontend stops reconnecting.
- **Heartbeat & reconnection:** Server sends `retry: 3000`, `id:` fields, `15s` `: heartbeat <ts>` comments, and an initial state snapshot on connect/reconnect. The frontend hook (`useOrderTracking`) runs a `45s` heartbeat watchdog, reconnects with capped exponential backoff (`1.5s → 15s`, max `8` attempts) sending `Last-Event-ID`, ignores out-of-order GPS frames, stops on permanent `401`/`403`/`404` errors, cancels readers/timers on unmount, and displays honest `Connecting` / `Live` / `Reconnecting` / `Disconnected` states. On reconnect with `Last-Event-ID`, the server pushes a fresh current snapshot rather than replaying historical events.
- **Redis Pub/Sub resilience & fallback:** The Redis subscriber resets automatically on `end`/`close` so subsequent connections re-subscribe cleanly. If publishing fails or the Redis subscriber is unavailable, `trackingGateway.publishEvent()` falls back to in-process `broadcastLocal()` so single-instance subscribers keep receiving updates without failing order/dispatch/location mutations.
- **ETA:** Haversine distance × `1.35` road-circuity factor ÷ clamped speed (fallback `22 km/h`). Responses explicitly mark `"approximate": true` and `"method": "haversine_approximation"`.

```bash
curl -N http://localhost:5000/api/orders/<ORDER_ID>/track \
  -H "Authorization: Bearer <CUSTOMER_JWT>" \
  -H "Accept: text/event-stream"
```

---

## 15. Payment Webhook Verification, Mock Checkout & Development Simulator

> **Assessment Disclosure:** Tomato Live uses a **mock payment simulation (`MOCK_GATEWAY`) only — no real money is charged** and no real payment gateway (e.g., Razorpay, Stripe, PayPal) is integrated. Orders are marked `PAID` strictly through the HMAC-verified webhook endpoint. Production mock checkout (`/api/payments/sessions*`) is **disabled by default (`ENABLE_MOCK_PAYMENT_DEMO=false`)** and returns `404` when disabled.

- Global JSON parsers bypass `/api/payments/webhook`; the route uses `express.raw({ type: '*/*', limit: '1mb' })`.
- Verifies `X-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(WEBHOOK_SECRET, "<t>.<raw body>")>` with `crypto.timingSafeEqual` and a **300-second** timestamp tolerance **before** parsing JSON.
- Validates event type (`payment.succeeded` / `payment.failed`), order existence, exact minor-unit amount match, and unique `providerEventId`. Processes inside a MongoDB transaction; late `payment.failed` events never downgrade a `PAID` order.
- **Feature-flagged `MOCK_GATEWAY` checkout UI (`/orders/:id/pay`):** When `ENABLE_MOCK_PAYMENT_DEMO=true` (local/staging demos only), newly placed unpaid orders redirect from `RestaurantMenuPage` and `CreateOrderPage` to `/orders/:id/pay`, where the customer can view the server-derived amount, `Session Status`, expiry (`15 min`), and disclaimer (`"Assessment Demo Only — No Real Money Charged."`), then trigger `Simulate Successful Payment` or `Simulate Failed Payment`. Completion invokes the signed webhook verification pipeline server-side and refetches order state directly from the backend — the frontend can never directly mark an order `PAID`. Failed payments remain unpaid and blocked from restaurant acceptance (`409 PAYMENT_REQUIRED`).

### Development-Only Payment Simulator

[scripts/simulate-payment.js](scripts/simulate-payment.js) reuses `buildSignatureHeader` from [webhookSignature.js](src/modules/payments/webhookSignature.js) to exercise the real webhook pipeline locally:

- Strictly refuses `NODE_ENV=production`.
- Accepts only loopback URLs (`localhost`, `127.0.0.1`, `::1`).
- Never modifies MongoDB directly and never logs `WEBHOOK_SECRET` or signatures.

```bash
# Local development only (requires local backend running on port 5000)
npm run simulate:payment -- --order-id=<24-hex-order-id> --amount=<order-total>
```

---

## 16. Gemini AI Support Architecture

`POST /api/support/ask` uses `@google/genai` (`gemini-3.5-flash-lite`) with 5 controlled backend tools:

1. `getOrderDetails(orderId)`
2. `getRiderLocation(orderId)`
3. `calculateETA(orderId)`
4. `getOrderTimeline(orderId)`
5. `classifyDelay(orderId)` — deterministic rules classifying `RESTAURANT_PREPARATION_DELAY`, `RIDER_ASSIGNMENT_DELAY`, `RIDER_TRAVEL_DELAY`, `PAYMENT_DELAY`, `LOCATION_UPDATE_DELAY`, or `UNKNOWN`.

Order ownership is enforced **before** calling Gemini. Every tool validates arguments and pins execution strictly to the pre-authorized `orderId` to block prompt injection. Missing location/ETA data is reported explicitly as unverifiable. Gemini outages fall back cleanly to a deterministic evidence-backed response (`fallbackUsed: true`).

---

## 17. Testing Instructions & Verified Results

```bash
# Backend
npm test
npm run lint
npm run format:check

# Frontend
cd frontend
npm test
npm run lint
npm run build
```

Verified local automated results at commit `f3efa5f`:

| Check                                              | Scope                 | Result                                                                                                                    |
| -------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Backend Jest (`npm test`)                          | Automated (in-memory) | **15/15 suites passed, 150/150 tests passed**                                                                             |
| Backend ESLint (`npx eslint src tests scripts`)    | Static check          | **PASS (0 errors, 0 warnings)**                                                                                           |
| Backend Prettier (modified backend tracking files) | Formatting            | **PASS**                                                                                                                  |
| Frontend unit tests (`npm --prefix frontend test`) | Automated (Node test) | **34/34 passed**                                                                                                          |
| Frontend ESLint (`npm --prefix frontend run lint`) | Static check          | **PASS (0 errors, 0 warnings)**                                                                                           |
| Frontend production build (`vite build`)           | Production bundle     | **PASS (2224 modules transformed)**                                                                                       |
| Isolated full-lifecycle E2E script                 | In-memory HTTP + SSE  | **PASS** (`PLACED → FAILED → PAID → ACCEPTED → READY → offer → accept → PICKED_UP → live GPS → DELIVERED`, 10 SSE frames) |

**In-memory stress simulator (`npm run simulate:stress` — 100 riders, 300 orders, 4 workers, 120s simulated window):**

- Orders assigned: **`300 / 300` (`100.00%`)** (`228` delivered during window)
- Offers: `537` created, `300` accepted, `51` rejected, `114` expired
- Failed jobs: **`0`**
- Double assignments: **`0`**
- Capacity violations: **`0`** (`153` over-capacity attempts blocked, `maxRiderLoadObserved: 2`)
- Dispatch latency (`ms`): `p50: 13.82`, `p95: 41.24`, `p99: 70.37`, `max: 128.11` _(earlier baseline run concurrently with Jest; idle run: `p50: 15.61`, `p95: 28.77`, `p99: 44.27`, `max: 60.48`)_

> **Automated vs. Live Production Verification:** All results above are **local automated checks** or **isolated in-memory tests/simulations** (and local read-only Vite preview QA for the public homepage). They are **not** claims of live production payment, GPS, SSE, or load-test verification on Render/Atlas/Redis Cloud. Live authenticated end-to-end mutations (payments, GPS pings, dispatch offers, and SSE streams) were **not** executed against production, and `ENABLE_MOCK_PAYMENT_DEMO` remains `false` in production.

---

## 18. Deployment Architecture (₹0 Hosting Stack)

| Component                 | Platform             | Configuration                                                                                                                                                                                                                                                        |
| ------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Backend API + Workers** | Render Free (Docker) | Single web service defined in [render.yaml](render.yaml); `RUN_WORKERS_IN_PROCESS=true` starts Express API, `dispatch.worker.js`, `offerExpiry.worker.js`, and `riderPresence.worker.js` in one container (`Dockerfile`, non-root `node` user, `/api/health` check). |
| **Frontend UI**           | Vercel Hobby         | Static Vite build with SPA rewrite fallback in [frontend/vercel.json](frontend/vercel.json); `VITE_API_BASE_URL` points to Render.                                                                                                                                   |
| **Database**              | MongoDB Atlas (M0)   | Replica set supporting multi-document ACID transactions.                                                                                                                                                                                                             |
| **Redis**                 | Redis Cloud (30 MB)  | Verified `maxmemory_policy: noeviction` (required by BullMQ) and `30`-connection limit.                                                                                                                                                                              |

Standalone worker commands (when scaling out from single-service mode):

```bash
npm start                 # API server (set RUN_WORKERS_IN_PROCESS=false when separated)
npm run worker:dispatch   # BullMQ dispatch worker + READY recovery sweep
npm run worker:expiry     # BullMQ offer-expiry worker + DB expiry sweep
npm run worker:presence   # Rider 60s offline detection sweep
```

**Evaluation window note:** Keep `ENABLE_EVAL_ENDPOINT=false` in normal production. Enable `ENABLE_EVAL_ENDPOINT=true` in Render **only** during the authorized automated grading window, warm up `/api/health` beforehand, and disable it afterward.

---

## 19. Known Limitations & Engineering Trade-Offs

- **Render free-tier cold starts:** Idle services sleep and take roughly `15–30s` to respond on the first request; cross-region Atlas/Redis round-trip latency was measured at `~230 ms`.
- **Redis Cloud Free throughput limit:** Free tier caps at `100 ops/sec` and `30` connections. Even after reducing GPS writes from `6` to `4` writes (`5` total Lua commands per ping), sustained 100-rider/5s traffic leaves minimal headroom for BullMQ and Pub/Sub traffic.
- **Mock payment provider only:** No real payment gateway (Razorpay/Stripe) is integrated; `POST /api/payments/webhook` expects HMAC-signed mock/evaluator events.
- **Haversine ETA approximation:** Uses straight-line distance × `1.35` road factor rather than live traffic routing APIs.
- **In-memory stress simulation:** `scripts/simulate-delivery.js` validates concurrency invariants and engine logic in memory; it is **not** equivalent to a live load test against Express + MongoDB Atlas M0 + Redis Cloud Free + Render.
- **SSE reconnect semantics:** Reconnecting clients receive a fresh current snapshot rather than historical missed-event replay by `Last-Event-ID`.
- **Admin placeholder pages:** Fleet listing (`GET /api/riders`) and aggregate metrics (`GET /api/admin/metrics`) are not yet exposed on the backend; the corresponding admin pages remain honestly labeled placeholders.
- **Shared dev/prod Atlas cluster:** Local `.env` and Render currently point to the same MongoDB Atlas cluster if unchanged; isolate a dedicated staging DB name before running concurrent demos or destructive tests.

---

## 20. Safe Demo & Test Login Instructions

No hardcoded production credentials are committed or published in this repository. To test the application safely without exposing real user accounts:

1. **Create fresh test accounts** via the Register page (`/register`) or `POST /api/auth/register`:
   - One `CUSTOMER` account (to browse menus, place orders, track over SSE, and ask AI support).
   - One `RESTAURANT` account (to accept paid orders and mark them `READY`).
   - One `RIDER` account (automatically receives a durable `RiderProfile` capacity record on registration).
   - _Note:_ Self-registration as `ADMIN` is blocked by design (`400`/`403`).
2. **Seed sample restaurants (local development only):**
   ```bash
   npm run seed:restaurants -- --owner-email=<your-test-restaurant-email>
   ```
   The seed script strictly refuses to run when `NODE_ENV=production`.
3. **Simulate payment locally (development only):**
   With the local backend running (`npm run dev`), run:
   ```bash
   npm run simulate:payment -- --order-id=<24-hex-order-id> --amount=<order-total>
   ```
   The simulator refuses `NODE_ENV=production` and non-loopback URLs.
4. **Automated grading:** When `ENABLE_EVAL_ENDPOINT=true` is enabled **only** during the authorized grading window, the evaluator may call `POST /api/eval/actors` to provision isolated test riders, restaurants, and customers with JWTs.

---

## 21. Feature Status Matrix

| Feature                                                                      | Status              | Notes                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public homepage (`/`) & guest restaurant/menu browsing                       | **Implemented**     | Unauthenticated discovery & cart exploration; auth/role gated before order placement (`frontend/tests/publicBrowse.test.js`).                                                                                                             |
| JWT Auth, bcrypt & RBAC (`CUSTOMER/RESTAURANT/RIDER/ADMIN`)                  | **Implemented**     | Verified by Jest (`tests/auth.test.js`); live `/api/auth/me` returns `401` when unauthenticated.                                                                                                                                          |
| Server-priced idempotent orders (`POST /api/orders`)                         | **Implemented**     | SHA-256 payload hash, replay header, concurrent duplicate safety (`tests/orders.test.js`).                                                                                                                                                |
| Role-scoped order history (`GET /api/orders`)                                | **Implemented**     | Query-spoofing protection, pagination (`limit <= 50`), status filter (`tests/orders.test.js`).                                                                                                                                            |
| Restaurant catalog, menu & incoming-orders feed                              | **Implemented**     | Public active catalog + owner-only `GET /api/restaurants/:id/orders` (`tests/restaurants.test.js`).                                                                                                                                       |
| Order state machine & cancellations                                          | **Implemented**     | `PLACED -> ACCEPTED -> READY -> PICKED_UP -> DELIVERED`; payment gate before accept.                                                                                                                                                      |
| Atomic Redis GEO GPS updates & 60s offline detection                         | **Implemented**     | `UPDATE_LOCATION_IF_NEWER_LUA` + `riderPresence.worker.js` (`tests/riders.test.js`).                                                                                                                                                      |
| BullMQ async dispatch, 30s expiry & `READY` recovery                         | **Implemented**     | Distributed locks, MongoDB transactions, partial unique indexes (`tests/dispatch.test.js`).                                                                                                                                               |
| Exact assessment hooks (`eval/actors`, `riders/:id/offers`)                  | **Implemented**     | Verified by unit/integration tests; `ENABLE_EVAL_ENDPOINT` stays `false` outside grading.                                                                                                                                                 |
| HMAC-SHA256 payment webhook & `MOCK_GATEWAY` checkout simulation             | **Implemented**     | Raw-body verification + replay protection (`tests/payments.test.js`); demo checkout gated by `ENABLE_MOCK_PAYMENT_DEMO=false` (no real money charged).                                                                                    |
| SSE live tracking, heartbeat, reconnect & Redis fallback                     | **Partial**         | Auth pre-check, `45s` watchdog, capped backoff reconnect, terminal close, and `broadcastLocal` fallback work (`tests/tracking.test.js`, `frontend/tests/trackingState.test.js`); historical replay by `Last-Event-ID` is not implemented. |
| Gemini AI support & deterministic fallback                                   | **Partial**         | Tool calling, prompt-injection guards & fallback pass mocked tests; live Gemini call was not re-probed in the read-only audit.                                                                                                            |
| Admin dashboard                                                              | **Partial**         | Live health & order management implemented; `AdminRestaurantsPage`, `AdminRidersPage`, and `AdminAnalyticsPage` are placeholders pending dedicated backend endpoints.                                                                     |
| Live infrastructure 100-rider / 300-order load test                          | **Partial**         | Verified via in-memory simulator (`npm run simulate:stress`); **not** executed against live Atlas/Redis/Render.                                                                                                                           |
| Real payment gateway (Razorpay / Stripe) checkout                            | **Not Implemented** | Only mock webhook ingestion (`MOCK_GATEWAY`) and loopback dev simulator exist.                                                                                                                                                            |
| Dedicated admin fleet/metrics APIs (`GET /api/riders`, `/api/admin/metrics`) | **Not Implemented** | Placeholder UI views remain honestly labeled.                                                                                                                                                                                             |
| Road-network routing ETA (OSRM / Google Routes)                              | **Not Implemented** | Pluggable ETA interface uses Haversine × `1.35` approximation.                                                                                                                                                                            |

---

## 22. AI Usage Log

### Runtime AI Integration (Application Feature)

- **Provider & SDK:** Google Gemini API via official `@google/genai` SDK (`gemini-3.5-flash-lite`, configurable via `GEMINI_API_KEY`).
- **Endpoint:** `POST /api/support/ask` (requires owning `CUSTOMER` or `ADMIN` JWT).
- **Controlled Backend Tools (exact names preserved):**
  1. `getOrderDetails`
  2. `getRiderLocation`
  3. `calculateETA`
  4. `getOrderTimeline`
  5. `classifyDelay` (deterministic rule-based classifier)
- **Safety & Grounding:** Order ownership is verified before calling Gemini; every tool validates arguments and pins execution strictly to the pre-authorized `orderId` to block prompt injection; missing location/ETA data is reported explicitly as unverifiable.
- **Deterministic Fallback:** When `GEMINI_API_KEY` is absent or the upstream Gemini call fails, the backend responds using verified MongoDB/Redis data only (`fallbackUsed: true`) without exposing secrets or inventing facts.

### Development AI Assistance

- An AI coding assistant was used during development to help scaffold modules, review architecture and security invariants, draft automated tests, diagnose deployment issues, and maintain documentation.
- Every generated change was reviewed against the codebase contracts and verified through local Prettier (on modified backend files), ESLint, Jest (`15/15` suites, `150/150` tests), frontend tests (`34/34`), and Vite production builds (`2224` modules).
- Live Gemini API usage statistics, token counts, and production latency metrics are **not** fabricated or claimed here.

---

## 23. Interview Discussion Topics & Future Improvements

- **Key trade-offs to discuss:**
  - Single Render Docker process (`RUN_WORKERS_IN_PROCESS=true`) for ₹0 hosting vs. independent horizontally scaled API and worker containers.
  - Atomic Lua `UPDATE_LOCATION_IF_NEWER_LUA` + JSON `SET ... EX` to cut Redis write commands by `33%` while preventing out-of-order GPS races.
  - Defense-in-depth dispatch invariants: Redis order lock + MongoDB transaction + `$expr` capacity check + partial unique indexes + `READY` recovery sweep.
  - Raw-body HMAC-SHA256 verification before JSON parsing + timing-safe comparison.
  - Browser fetch-based SSE (`Authorization` header) vs. native `EventSource` (no custom headers).
  - Client-side `localStorage` JWT trade-off vs. `HttpOnly; Secure; SameSite` cookies.
- **Future improvements:**
  - Integrate a real payment gateway (e.g., Razorpay/Stripe) with customer checkout UI and refund handling.
  - Isolate staging vs. production databases and co-locate Render, Atlas, and Redis in the same cloud region.
  - Add road-network routing adapter (OSRM / Google Routes / Mapbox) to replace the Haversine ETA provider.
  - Add backend fleet/metrics endpoints (`GET /api/riders`, `GET /api/admin/metrics`) and wire remaining admin placeholder views.
  - Add Redis-backed event buffer / stream for true `Last-Event-ID` SSE replay.
  - Run a containerized live MongoDB + Redis integration/load test suite in CI.
