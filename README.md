# Tomato Live – Real-Time Food Order Dispatch & Rider Tracking System

Production-style backend system for real-time food order management, HMAC-verified payment processing, high-frequency rider GPS ingestion, concurrency-safe asynchronous dispatch, Server-Sent Events (SSE) tracking, and grounded Gemini AI customer support.

---

## 1. Project Overview

Tomato Live models the core backend of a modern food-delivery dispatch platform built as a **modular monolith** with **separately executable background workers**. Every state-critical operation uses ACID transactions, atomic conditional updates, unique database invariants, or Redis-backed distributed coordination.

Interactive OpenAPI / Swagger documentation is served at **`/docs`** (raw JSON at **`/docs.json`**).

---

## 2. Problem Statement

Real-time delivery platforms fail under load when naive implementations allow:

- Duplicate orders from retried client requests.
- Fake or replayed payment webhooks accepting unpaid orders.
- Double-assigned orders or riders exceeding concurrent delivery capacity under race conditions.
- High-frequency GPS writes overloading the primary database.
- Dispatch blocking restaurant HTTP requests.
- AI support chatbots hallucinating delivery status, rider locations, or ETAs.

Tomato Live addresses each failure mode with explicit engineering invariants verified by automated tests and a multi-worker concurrency simulator.

---

## 3. Technology Stack

| Layer                 | Technology                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------- |
| Runtime               | Node.js `>= 20` (ES Modules)                                                             |
| API Framework         | Express.js                                                                               |
| Database              | MongoDB Atlas + Mongoose (replica set transactions & partial unique indexes)             |
| Cache / GEO / Pub-Sub | Redis (`ioredis`)                                                                        |
| Job Queues / Workers  | BullMQ                                                                                   |
| Auth & Security       | JWT (`jsonwebtoken`), `bcrypt`, `helmet`, `cors`, HMAC-SHA256 (`crypto.timingSafeEqual`) |
| Validation            | Zod                                                                                      |
| Realtime              | Server-Sent Events (SSE) over Redis Pub/Sub                                              |
| AI Support            | Google Gemini API (`@google/genai`) with controlled backend tool calling                 |
| API Docs              | Swagger UI + OpenAPI 3.0.3 (`swagger-ui-express`)                                        |
| Logging               | Pino + `pino-http` (with sensitive header redaction)                                     |
| Testing & Quality     | Jest, Supertest, ESLint 9, Prettier                                                      |

---

## 4. Architecture Diagram

```mermaid
flowchart LR
  Customer["Customer"] -->|"POST /api/orders"| API["Express API Server"]
  Customer -->|"GET /api/orders/:id/track (SSE)"| API
  Customer -->|"POST /api/support/ask"| API
  Gateway["Payment Gateway"] -->|"POST /api/payments/webhook"| API
  Restaurant["Restaurant"] -->|"POST /api/orders/:id/status"| API
  Rider["Rider"] -->|"POST /api/riders/:id/location"| API
  Rider -->|"GET/POST /api/riders/:id/offers"| API

  API -->|"Transactions & Indexes"| Mongo[("MongoDB Atlas")]
  API -->|"GEOADD / Pub-Sub"| Redis[("Redis")]
  API -->|"Enqueue READY job"| BullMQ["BullMQ Queues"]

  BullMQ --> DispatchW["dispatch.worker.js"]
  BullMQ --> ExpiryW["offerExpiry.worker.js"]
  DispatchW --> Redis
  DispatchW --> Mongo
  ExpiryW --> Mongo
  ExpiryW --> BullMQ

  PresenceW["riderPresence.worker.js"] -->|"Atomic Lua Sweep"| Redis
  Redis -->|"PSUBSCRIBE tracking:order:*"| API
  API -->|"Tool Calling"| Gemini["Gemini API"]
```

For full architectural details, see [docs/architecture.md](docs/architecture.md).

---

## 5. Folder Structure

```text
src/
  config/         # env.js, db.js, redis.js, logger.js, openapi.js
  middleware/     # auth.js, validate.js, requestId.js, httpLogger.js, notFound.js, errorHandler.js
  modules/
    health/       # GET /api/health
    auth/         # User model, bcrypt/JWT auth & RBAC
    restaurants/  # Trusted Restaurant & menu model
    orders/       # Order, OrderEvent, IdempotencyRecord, state machine
    payments/     # Payment, WebhookEvent, HMAC-SHA256 verification
    riders/       # Redis GEO location service & RiderProfile capacity model
    dispatch/     # DispatchOffer model & concurrency-safe dispatch engine
    tracking/     # ETA service & SSE tracking controller/service
    support/      # Gemini tool calling & deterministic delay classifier
    eval/         # Feature-flagged POST /api/eval/actors
  queues/         # BullMQ queue producers (dispatch.queue.js)
  workers/        # dispatch.worker.js, offerExpiry.worker.js, riderPresence.worker.js
  realtime/       # Redis Pub/Sub SSE gateway (trackingGateway.js)
  utils/          # ApiError, ApiResponse, asyncHandler, metrics
  app.js          # Express application factory
  server.js       # Fail-fast bootstrap & graceful shutdown
scripts/
  verify-connections.js   # Live MongoDB & Redis verification script
  simulate-delivery.js    # Concurrency & load simulator
docs/
  architecture.md
  database-schema.md
tests/            # 12 Jest + Supertest suites
```

---

## 6. Database Design

Full schema definitions, indexes, and Redis key structures are documented in [docs/database-schema.md](docs/database-schema.md).

Collections:

- `users`, `restaurants`, `orders`, `orderevents`, `idempotencyrecords`
- `payments`, `webhookevents`
- `riderprofiles`, `dispatchoffers`

---

## 7. API Reference

Interactive documentation: **`GET /docs`** (OpenAPI JSON: **`GET /docs.json`**).

| Method | Endpoint                                 | Auth                           | Notes                                          |
| ------ | ---------------------------------------- | ------------------------------ | ---------------------------------------------- |
| `GET`  | `/api/health`                            | Public                         | App, MongoDB, and Redis health                 |
| `POST` | `/api/auth/register`                     | Public                         | Register `CUSTOMER`, `RESTAURANT`, or `RIDER`  |
| `POST` | `/api/auth/login`                        | Public                         | Issue HS256 JWT                                |
| `GET`  | `/api/auth/me`                           | Bearer JWT                     | Authenticated user profile                     |
| `POST` | `/api/orders`                            | `CUSTOMER` + `Idempotency-Key` | Server-priced idempotent order creation        |
| `GET`  | `/api/orders/:id`                        | Participant / `ADMIN`          | Order JSON (`id`, `status`, `total`, ...)      |
| `POST` | `/api/orders/:id/status`                 | Role & ownership               | Legal transitions; `READY` enqueues dispatch   |
| `GET`  | `/api/orders/:id/track`                  | Owning `CUSTOMER` / `ADMIN`    | Live SSE stream                                |
| `POST` | `/api/payments/webhook`                  | `X-Signature` HMAC-SHA256      | Raw-body verified idempotent webhook           |
| `POST` | `/api/riders/:id/location`               | `RIDER` (self only)            | Redis GEO GPS ingestion                        |
| `GET`  | `/api/riders/:id/offers`                 | `RIDER` (self only)            | Returns `{ offers: [{ offer_id, order_id }] }` |
| `POST` | `/api/riders/:id/offers/:offerId/accept` | `RIDER` (self only)            | Atomic offer accept & capacity reserve         |
| `POST` | `/api/riders/:id/offers/:offerId/reject` | `RIDER` (self only)            | Rejects & enqueues next rider offer            |
| `POST` | `/api/support/ask`                       | Owning `CUSTOMER` / `ADMIN`    | Grounded Gemini AI support                     |
| `POST` | `/api/eval/actors`                       | `ENABLE_EVAL_ENDPOINT=true`    | Bulk evaluation actors (`404` when disabled)   |

All error responses share one consistent structure:

```json
{
  "success": false,
  "message": "Unauthorized",
  "code": "UNAUTHORIZED"
}
```

---

## 8. Dispatch Algorithm

Transitioning an order to `READY` commits to MongoDB and asynchronously enqueues a BullMQ job on `order-dispatch` — dispatch **never** executes inside the HTTP request.

1. Acquire Redis distributed lock `dispatch:order:lock:<orderId>` (`SET NX PX`).
2. Verify order is `READY`, unassigned (`riderId: null`), and has no active `PENDING` offer.
3. Query `GEOSEARCH` via `riderLocationService.getNearbyOnlineRiders()` (excludes offline and silent > 60s riders).
4. Exclude riders already offered this order.
5. Filter by durable `RiderProfile` capacity (`isAvailable !== false` and `activeOrders < capacity`).
6. Sort eligible riders by distance ascending and select the nearest.
7. Transactionally create a `PENDING` `DispatchOffer` with a **30-second TTL**.
8. Notify rider and schedule a BullMQ delayed `offer-expiry` job (`delay: 30_000ms`).
9. If rejected/expired, re-enqueue for the next eligible rider; if none remain, retry with controlled backoff (`5s → 10s → 20s → 30s`, max 5 attempts) and expanded radius (`3 → 5 → 10 → 15 → 25 km`).

---

## 9. Concurrency Protection

- **Order idempotency:** Unique `{ customerId, key }` index on `IdempotencyRecord` + canonical payload SHA-256 hash + MongoDB transaction. Concurrent identical requests return one created order (`X-Idempotent-Replay: true`); mismatched payloads return `409 IDEMPOTENCY_KEY_CONFLICT`.
- **Single active rider per order & single pending/accepted offer:** Partial unique indexes on `DispatchOffer` (`uniq_pending_offer_per_order`, `uniq_accepted_offer_per_order`) plus unique `{ orderId, riderId }`.
- **Atomic capacity reservation:** `RiderProfile.findOneAndUpdate({ userId, $expr: { $lt: ['$activeOrders', '$capacity'] } }, { $inc: { activeOrders: 1 } })` inside the acceptance transaction guarantees `activeOrders <= capacity`.
- **Full rollback:** If order assignment (`status: 'READY', riderId: null`) fails, both offer acceptance and capacity increment roll back cleanly.
- **Late acceptance:** Offers past `expiresAt` return `409 OFFER_EXPIRED` and trigger next dispatch.
- **Capacity release:** `DELIVERED` and `CANCELLED` transitions atomically decrement `activeOrders` and cancel pending offers.

---

## 10. Redis GEO Implementation

| Key                         | Type           | Purpose                                                  |
| --------------------------- | -------------- | -------------------------------------------------------- |
| `riders:locations`          | GEO            | `GEOADD riders:locations lng lat riderId` / `GEOSEARCH`  |
| `riders:last_seen`          | Sorted Set     | `ZADD riders:last_seen unixMs riderId` / `ZRANGEBYSCORE` |
| `riders:status`             | Hash           | `ONLINE` / `OFFLINE` status                              |
| `rider:meta:<riderId>`      | Hash (1h TTL)  | `lat`, `lng`, `heading`, `speed`, `updatedAt`            |
| `riders:offline_sweep:lock` | String (PX NX) | Distributed lock for `riderPresence.worker.js`           |

Every GPS ping executes in **one Redis pipeline** (zero MongoDB writes). Riders silent for **> 60 seconds** are excluded immediately at query time and atomically swept `OFFLINE` via a server-side Lua script that re-checks `ZSCORE <= cutoffMs` before removing the rider.

---

## 11. Payment Webhook Security

Global JSON/URL-encoded parsers skip `/api/payments/webhook`. The route attaches `express.raw({ type: '*/*', limit: '1mb' })` and verifies the exact raw bytes **before** calling `JSON.parse()`.

- **Header:** `X-Signature: t=<unix seconds>,v1=<hex signature>`
- **Formula:** `HMAC-SHA256(WEBHOOK_SECRET, "<t>.<raw body>")`
- **Comparison:** `crypto.timingSafeEqual`
- **Timestamp tolerance:** `300` seconds (5 minutes)
- **Integrity:** Minor-unit amount check vs `order.total`, unique `providerEventId` on `WebhookEvent` & `Payment`, partial unique index preventing duplicate `SUCCEEDED` payments per order, and transactional order update. Late `payment.failed` events never downgrade a `PAID` order.

```js
import crypto from 'node:crypto';

const secret = process.env.WEBHOOK_SECRET || 'whsec_aiopen_r2_test';
const rawBody = JSON.stringify({
  id: 'evt_123',
  type: 'payment.succeeded',
  data: { order_id: '<ORDER_ID>', amount: 450 },
});
const t = Math.floor(Date.now() / 1000);
const v1 = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');

await fetch('http://localhost:5000/api/payments/webhook', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Signature': `t=${t},v1=${v1}` },
  body: rawBody,
});
```

---

## 12. SSE Tracking

`GET /api/orders/:id/track` opens a `text/event-stream` connection backed by Redis Pub/Sub (`PSUBSCRIBE tracking:order:*`, one shared subscriber connection per API instance).

- Events: `order.status`, `rider.assigned`, `rider.location`, `delivery.eta`.
- Sends `retry: 3000`, `id:` fields, initial state snapshot, `Last-Event-ID` reconnect acknowledgement, and 15-second `: heartbeat` comments.

```bash
curl -N http://localhost:5000/api/orders/<ORDER_ID>/track \
  -H "Authorization: Bearer <CUSTOMER_JWT>" \
  -H "Accept: text/event-stream"
```

---

## 13. ETA Calculation

Initial ETA uses a pluggable provider (`src/modules/tracking/eta.service.js`) defaulting to **Haversine distance × `1.35` urban road-circuity multiplier ÷ clamped speed (fallback `22 km/h`)**. Responses explicitly include `"approximate": true`, `"method": "haversine_approximation"`, `"straightLineDistanceKm"`, and `"estimatedDistanceKm"` so straight-line distance is never misrepresented as exact road navigation.

---

## 14. AI Tool Calling

`POST /api/support/ask` uses the official **`@google/genai`** SDK (`gemini-3.5-flash-lite`).

Controlled backend tools:

1. `getOrderDetails(orderId)`
2. `getRiderLocation(orderId)`
3. `calculateETA(orderId)`
4. `getOrderTimeline(orderId)`
5. `classifyDelay(orderId)` — deterministic rules classifying `RESTAURANT_PREPARATION_DELAY`, `RIDER_ASSIGNMENT_DELAY`, `RIDER_TRAVEL_DELAY`, `PAYMENT_DELAY`, `LOCATION_UPDATE_DELAY`, `UNKNOWN`

Order ownership is enforced **before** invoking Gemini, tool arguments are pinned strictly to the pre-authorized `orderId` (defending against prompt injection), missing data is reported honestly as unverifiable, and Gemini outages fall back to a deterministic evidence-backed response (`fallbackUsed: true`).

---

## 15. Installation Instructions

```bash
git clone <your-repo-url>
cd Tomato-live
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
```

---

## 16. Environment Configuration

| Variable               | Required | Default                | Description                                                            |
| ---------------------- | -------- | ---------------------- | ---------------------------------------------------------------------- |
| `PORT`                 | No       | `5000`                 | HTTP port (`1–65535`)                                                  |
| `NODE_ENV`             | No       | `development`          | `development`, `test`, or `production`                                 |
| `MONGODB_URI`          | Yes      | —                      | MongoDB Atlas replica-set URI (`mongodb+srv://.../tomato-live`)        |
| `REDIS_URL`            | Yes      | —                      | TCP Redis URL (`redis://` or `rediss://`)                              |
| `JWT_SECRET`           | Yes      | —                      | Random secret (`>= 16` chars; 32+ bytes recommended)                   |
| `JWT_EXPIRES_IN`       | No       | `1d`                   | JWT TTL                                                                |
| `WEBHOOK_SECRET`       | Yes      | `whsec_aiopen_r2_test` | HMAC-SHA256 webhook verification secret                                |
| `GEMINI_API_KEY`       | No       | `""`                   | Google Gemini API key (optional; deterministic fallback used if empty) |
| `ENABLE_EVAL_ENDPOINT` | No       | `false`                | Enables `POST /api/eval/actors` (`true` only where required)           |

Verify live connectivity before starting:

```bash
npm run verify:connections
```

---

## 17. Testing Instructions

```bash
npm test             # Run all 12 Jest + Supertest suites
npm run lint         # ESLint check
npm run format:check # Prettier check
```

---

## 18. Simulator Instructions

```bash
npm run simulate         # 100 moving riders, 200 orders, 5s GPS updates
npm run simulate:stress  # 100 moving riders, 300 orders over 2 simulated minutes, 4 workers
```

Measured embedded-engine simulation results (`scripts/simulate-delivery.js`, in-memory transactional/Redis adapter):

| Metric                               |    100 Riders / 200 Orders |    100 Riders / 300 Orders |
| ------------------------------------ | -------------------------: | -------------------------: |
| Wall Duration                        |                  `1563 ms` |                  `5577 ms` |
| GPS Pings Ingested                   |                     `4900` |                     `4900` |
| Offers Created / Accepted            |                `244 / 200` |                `537 / 300` |
| Offers Rejected / Expired            |                  `27 / 12` |                 `51 / 114` |
| Assignment Success Rate              |                  `100.00%` |                  `100.00%` |
| Failed Jobs                          |                        `0` |                        `0` |
| **Double Assignments**               |                    **`0`** |                    **`0`** |
| **Capacity Violations**              |                    **`0`** |                    **`0`** |
| Over-Capacity Attempts Blocked       |                        `6` |                      `153` |
| Dispatch Latency (`avg / p95 / max`) | `12.84 / 19.88 / 31.97 ms` | `17.03 / 37.74 / 77.06 ms` |

---

## 19. Deployment Instructions

API and background workers are independently executable processes from the same repository (do **not** run BullMQ workers inside the web process alone):

| Service               | Start Command                                                          |
| --------------------- | ---------------------------------------------------------------------- |
| API Server            | `npm start` (`node src/server.js`)                                     |
| Dispatch Worker       | `npm run worker:dispatch` (`node src/workers/dispatch.worker.js`)      |
| Offer Expiry Worker   | `npm run worker:expiry` (`node src/workers/offerExpiry.worker.js`)     |
| Rider Presence Worker | `npm run worker:presence` (`node src/workers/riderPresence.worker.js`) |

Deployment manifests included:

- **`Dockerfile` & `.dockerignore`** — Non-root `node:22-alpine` production image with `/api/health` healthcheck.
- **`render.yaml`** — Blueprint defining all 4 independent services with `sync: false` secrets.
- **`Procfile`** — Multi-process manifest for Railway / Heroku-style hosts.

Production checklist:

1. Use a MongoDB Atlas replica set (transactions required) and restrict Network Access appropriately.
2. Set Redis eviction policy to **`noeviction`** (so BullMQ jobs are never evicted under memory pressure) and monitor connection count on free tiers (Redis Cloud free plan allows 30 connections).
3. Use a strong random `JWT_SECRET` (32+ bytes) and rotate secrets out-of-band.
4. Keep `ENABLE_EVAL_ENDPOINT=false` in normal production; enable only in isolated evaluation environments.

---

## 20. Known Limitations

- **Redis Cloud free tier eviction policy:** Verified Redis Cloud database currently uses `volatile-lru`; change to `noeviction` before running sustained BullMQ workloads.
- **Live Gemini API key not yet set:** AI support tool calling was tested with a mock `@google/genai` client and deterministic fallback; live Gemini API responses require setting `GEMINI_API_KEY`.
- **ETA approximation:** Uses Haversine × `1.35` road multiplier rather than live turn-by-turn traffic routing (adapter interface ready for external routing APIs).
- **Simulator transport:** `scripts/simulate-delivery.js` executes the real services against an in-memory ACID/Redis adapter for fast deterministic stress runs; production network latency against remote Atlas/Redis Cloud will be higher.
- **SSE reconnect history:** Clients receive a fresh snapshot on reconnect rather than replaying historical missed events by ID.
- **Transitive audit warnings:** `npm audit` previously noted 3 transitive dependency advisories (mostly in dev tooling); no breaking `--force` upgrade was applied.
