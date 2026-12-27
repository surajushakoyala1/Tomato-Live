# Tomato Live – System Architecture

This document consolidates and updates [docs/architecture.md](docs/architecture.md) and [docs/database-schema.md](docs/database-schema.md) to reflect the current codebase (baseline commit `9cb01cf` plus uncommitted Stages 1–4 polish).

---

## 1. Architectural Overview

Tomato Live is a **modular monolith** with **separately executable background workers** paired with a **React / Vite** single-page application. Each domain module under `src/modules/` encapsulates its own models, validators, services, controllers, and routes while sharing centralized infrastructure (`config`, `middleware`, `queues`, `realtime`, `utils`).

### Runtime Processes

| Process                   | Entry Point                           | Standalone Command        | Role                                                                                                                                                   |
| ------------------------- | ------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **API Server**            | `src/server.js`                       | `npm start`               | Express HTTP API, SSE tracking gateway (shared Redis Pub/Sub subscriber), BullMQ job producer. Hosts the 3 workers when `RUN_WORKERS_IN_PROCESS=true`. |
| **Dispatch Worker**       | `src/workers/dispatch.worker.js`      | `npm run worker:dispatch` | Consumes `order-dispatch` jobs, queries Redis GEO, creates 30s offers, and runs startup + periodic (15s) `READY`-order recovery sweeps.                |
| **Offer Expiry Worker**   | `src/workers/offerExpiry.worker.js`   | `npm run worker:expiry`   | Consumes delayed 30s `offer-expiry` jobs and runs periodic (5s) DB recovery sweeps for expired pending offers.                                         |
| **Rider Presence Worker** | `src/workers/riderPresence.worker.js` | `npm run worker:presence` | Distributed-lock guarded sweep (10s) marking riders silent `> 60s` as `OFFLINE` via atomic Lua script.                                                 |

---

## 2. High-Level Architecture Diagram

```mermaid
flowchart LR
  UI["React / Vite Frontend (Vercel)"] -->|"REST + Bearer JWT"| API["Express API Server"]
  UI -->|"fetch SSE stream"| API
  Webhook["Mock Payment / Evaluator"] -->|"HMAC-SHA256 raw body"| API

  API -->|"ACID Transactions"| Mongo[("MongoDB Atlas")]
  API -->|"Atomic Lua GEO / Pub-Sub"| Redis[("Redis Cloud")]
  API -->|"Enqueue READY job"| Queue["BullMQ Queues"]

  Queue --> DispatchW["dispatch.worker.js"]
  Queue --> ExpiryW["offerExpiry.worker.js"]
  DispatchW -->|"Lock + Offer + Recovery Sweep"| Mongo
  DispatchW --> Redis
  ExpiryW --> Mongo
  ExpiryW --> Queue

  PresenceW["riderPresence.worker.js"] -->|"Atomic Lua Offline Sweep"| Redis
  Redis -->|"PSUBSCRIBE tracking:order:*"| API
  API -->|"Controlled Tool Calling"| Gemini["Gemini API"]
```

---

## 3. Core Architectural Decisions

1. **Zero dispatch work inside HTTP handlers:** Transitioning an order to `READY` commits to MongoDB and enqueues a BullMQ job afterward; if enqueue fails transiently, the `READY`-order recovery sweep catches it after a 15-second grace period (and on worker restart).
2. **High-frequency GPS kept out of MongoDB:** Rider pings execute inside a single atomic Lua script (`UPDATE_LOCATION_IF_NEWER_LUA`), performing `1 ZSCORE` stale-timestamp guard + `4` writes (`GEOADD`, `ZADD`, `HSET`, `SET ... EX`). MongoDB stores only durable capacity state (`RiderProfile`).
3. **One shared Redis Pub/Sub subscriber per API instance with resilient fallback:** `trackingGateway.js` uses `PSUBSCRIBE tracking:order:*` so multiple SSE subscribers share one Redis subscription per instance, resets subscriber state automatically on `end`/`close` for clean re-subscription, falls back to in-process `broadcastLocal()` if Redis Pub/Sub publish fails or the subscriber is unavailable, disables idle socket timeouts (`setTimeout(0)`/`setKeepAlive`/`setNoDelay`), emits `15s` heartbeats, and closes streams cleanly on terminal order statuses (`DELIVERED`/`CANCELLED`).
4. **Raw body isolation & feature-flagged `MOCK_GATEWAY` checkout:** Global JSON/URL-encoded parsers explicitly skip `/api/payments/webhook`, ensuring `express.raw()` feeds exact unmodified bytes into HMAC-SHA256 `crypto.timingSafeEqual` verification before JSON parsing. Optional assessment checkout session routes (`/api/payments/sessions*`) are disabled by default via `ENABLE_MOCK_PAYMENT_DEMO=false` (returning `404`), never charge real money, and settle strictly through the signed webhook pipeline.
5. **Public discovery with strict role-gated mutations:** The React SPA exposes `/` (`HomePage`), `/restaurants`, and `/restaurants/:id` publicly for guest browsing and cart exploration via `GET /api/restaurants` and `GET /api/restaurants/:id/menu`. Authentication and RBAC (`CUSTOMER` / `RESTAURANT` / `RIDER` / `ADMIN`) protect order creation (`POST /api/orders`), mock checkout (`/orders/:id/pay`), incoming restaurant feeds, rider offers/GPS, SSE tracking (`fetch()` with `Authorization: Bearer <JWT>` + `45s` heartbeat watchdog + capped exponential backoff reconnect + `isNewerLocationEvent` guard), and AI support.
6. **Defense in depth for concurrency:** Combines Redis distributed locks (`SET PX NX` + Lua token-checked release), MongoDB ACID transactions, atomic conditional updates (`$expr`), and partial unique database indexes.
7. **Strict AI grounding:** Ownership is checked before invoking Gemini (`@google/genai`), tool arguments are pinned to the authorized `orderId`, and outages degrade gracefully to a deterministic fallback.

---

## 4. MongoDB Data Model

### 4.1 `users` (`src/modules/auth/user.model.js`)

| Field        | Type   | Notes                                                        |
| ------------ | ------ | ------------------------------------------------------------ |
| `name`       | String | Required, 2–100 chars                                        |
| `email`      | String | Required, unique, lowercased, indexed                        |
| `password`   | String | Bcrypt hash (10 rounds), `select: false`, stripped from JSON |
| `role`       | String | `CUSTOMER \| RESTAURANT \| RIDER \| ADMIN`, indexed          |
| `timestamps` | Date   | `createdAt`, `updatedAt`                                     |

### 4.2 `restaurants` (`src/modules/restaurants/restaurant.model.js`)

| Field      | Type          | Notes                                                                          |
| ---------- | ------------- | ------------------------------------------------------------------------------ |
| `ownerId`  | ObjectId      | Ref `User`, indexed                                                            |
| `name`     | String        | Required                                                                       |
| `isActive` | Boolean       | Default `true`, indexed                                                        |
| `location` | GeoJSON Point | Optional `{ type: 'Point', coordinates: [lng, lat] }`, sparse `2dsphere` index |
| `menu`     | Array         | Embedded trusted items `{ itemId, name, price, isAvailable }`                  |

### 4.3 `orders` (`src/modules/orders/order.model.js`)

| Field                                            | Type             | Notes                                                                |
| ------------------------------------------------ | ---------------- | -------------------------------------------------------------------- |
| `customerId`                                     | ObjectId         | Ref `User`, indexed                                                  |
| `restaurantId`                                   | ObjectId         | Ref `Restaurant`, indexed                                            |
| `riderId`                                        | ObjectId \| null | Ref `User`, indexed                                                  |
| `items`                                          | Array            | Immutable snapshot `{ itemId, name, price, quantity, subtotal }`     |
| `total`                                          | Number           | Backend-calculated in minor units                                    |
| `status`                                         | String           | `PLACED \| ACCEPTED \| READY \| PICKED_UP \| DELIVERED \| CANCELLED` |
| `paymentStatus`                                  | String           | `PENDING \| PAID \| FAILED \| REFUNDED`                              |
| `deliveryLocation`                               | Object           | `{ lat, lng, address? }`                                             |
| `idempotencyKey`                                 | String           | Unique per customer (sparse compound index)                          |
| `cancelledAt / cancelledBy / cancellationReason` | Metadata         | Populated on cancellation                                            |

**Indexes:** `{ customerId: 1, createdAt: -1 }`, `{ restaurantId: 1, status: 1, createdAt: -1 }`, `{ riderId: 1, status: 1 }`, `{ riderId: 1, createdAt: -1 }`, `{ createdAt: -1 }`, `{ status: 1, paymentStatus: 1, createdAt: 1 }`, unique sparse `{ customerId: 1, idempotencyKey: 1 }`.

### 4.4 `orderevents` (`src/modules/orders/orderEvent.model.js`)

| Field            | Type           | Notes                                                                 |
| ---------------- | -------------- | --------------------------------------------------------------------- |
| `orderId`        | ObjectId       | Ref `Order`, indexed                                                  |
| `previousStatus` | String \| null | Status before event                                                   |
| `newStatus`      | String         | Status after event                                                    |
| `actor`          | Object         | `{ id, role }` (`CUSTOMER \| RESTAURANT \| RIDER \| ADMIN \| SYSTEM`) |
| `timestamp`      | Date           | Indexed with `orderId` (`{ orderId: 1, timestamp: 1 }`)               |
| `metadata`       | Mixed          | Event-specific audit payload                                          |

### 4.5 `idempotencyrecords` (`src/modules/orders/idempotencyRecord.model.js`)

| Field                           | Type             | Notes                                   |
| ------------------------------- | ---------------- | --------------------------------------- |
| `customerId`                    | ObjectId         | Ref `User`                              |
| `key`                           | String           | `Idempotency-Key` header                |
| `requestHash`                   | String           | Canonical SHA-256 hash of order payload |
| `status`                        | String           | `IN_PROGRESS \| COMPLETED`              |
| `orderId`                       | ObjectId \| null | Created order reference                 |
| `responseStatus / responseBody` | Mixed            | Replayed verbatim on duplicate requests |
| `createdAt`                     | Date             | TTL index (`86400s` / 24 hours)         |

**Indexes:** Unique `{ customerId: 1, key: 1 }`, TTL on `createdAt`.

### 4.6 `payments` (`src/modules/payments/payment.model.js`)

| Field             | Type     | Notes                                         |
| ----------------- | -------- | --------------------------------------------- |
| `orderId`         | ObjectId | Ref `Order`                                   |
| `providerEventId` | String   | Unique                                        |
| `provider`        | String   | Default `MOCK_GATEWAY`                        |
| `amount`          | Number   | Verified against `order.total` in minor units |
| `currency`        | String   | Default `INR`                                 |
| `status`          | String   | `PENDING \| SUCCEEDED \| FAILED \| REFUNDED`  |
| `rawEventType`    | String   | `payment.succeeded \| payment.failed`         |

**Indexes:** Unique `providerEventId`, `{ orderId: 1, createdAt: -1 }`, **partial unique** `{ orderId: 1 }` where `status: 'SUCCEEDED'`.

### 4.7 `paymentsessions` (`src/modules/payments/paymentSession.model.js`)

Used only when `ENABLE_MOCK_PAYMENT_DEMO=true` (disabled by default in production). Represents an assessment-only `MOCK_GATEWAY` checkout session (**no real money is charged**).

| Field             | Type           | Notes                                                        |
| ----------------- | -------------- | ------------------------------------------------------------ |
| `sessionId`       | String         | Required, unique                                             |
| `orderId`         | ObjectId       | Ref `Order`, indexed                                         |
| `customerId`      | ObjectId       | Ref `User`, indexed                                          |
| `provider`        | String         | Default `MOCK_GATEWAY`                                       |
| `amount`          | Number         | Server-derived from `Order.total` (non-negative minor units) |
| `currency`        | String         | Default `INR`                                                |
| `status`          | String         | `CREATED \| PROCESSING \| SUCCEEDED \| FAILED \| EXPIRED`    |
| `providerEventId` | String \| null | Partial unique index (string values only)                    |
| `expiresAt`       | Date           | 15-minute checkout session TTL, indexed                      |
| `completedAt`     | Date \| null   | Timestamp when webhook simulation settled                    |

**Indexes:** Unique `sessionId`, `{ orderId: 1, status: 1, createdAt: -1 }`, partial unique `providerEventId` (`{ $type: 'string' }`), `expiresAt`.

### 4.8 `webhookevents` (`src/modules/payments/webhookEvent.model.js`)

| Field                | Type   | Notes                                    |
| -------------------- | ------ | ---------------------------------------- |
| `providerEventId`    | String | Unique                                   |
| `eventType`          | String | Indexed                                  |
| `orderId`            | String | Indexed                                  |
| `signatureTimestamp` | Number | Verified Unix seconds from `X-Signature` |
| `payloadHash`        | String | SHA-256 of exact raw body                |
| `status`             | String | `PROCESSING \| PROCESSED \| FAILED`      |

### 4.9 `riderprofiles` (`src/modules/riders/riderProfile.model.js`)

| Field          | Type     | Notes                                                   |
| -------------- | -------- | ------------------------------------------------------- |
| `userId`       | ObjectId | Ref `User`, unique                                      |
| `capacity`     | Number   | Max concurrent active orders (`>= 1`)                   |
| `activeOrders` | Number   | Atomically maintained (`0 <= activeOrders <= capacity`) |
| `isAvailable`  | Boolean  | Indexed                                                 |

### 4.10 `dispatchoffers` (`src/modules/dispatch/dispatchOffer.model.js`)

| Field                                 | Type     | Notes                                                     |
| ------------------------------------- | -------- | --------------------------------------------------------- |
| `orderId`                             | ObjectId | Ref `Order`                                               |
| `riderId`                             | ObjectId | Ref `User`                                                |
| `status`                              | String   | `PENDING \| ACCEPTED \| REJECTED \| EXPIRED \| CANCELLED` |
| `distanceKm`                          | Number   | Distance at offer creation                                |
| `attempt`                             | Number   | Offer attempt sequence                                    |
| `searchRadiusKm`                      | Number   | Search radius used                                        |
| `offeredAt / expiresAt / respondedAt` | Date     | 30-second expiry window                                   |

**Indexes:**

- Unique `{ orderId: 1, riderId: 1 }` (never offers same order to same rider twice)
- Partial unique `uniq_accepted_offer_per_order` (`{ orderId: 1 }` where `status: 'ACCEPTED'`)
- Partial unique `uniq_pending_offer_per_order` (`{ orderId: 1 }` where `status: 'PENDING'`)
- Lookup indexes: `{ riderId: 1, status: 1, expiresAt: 1 }`, `{ status: 1, expiresAt: 1 }`

---

## 5. Redis Design

| Key / Pattern                   | Type                | Purpose                                                                                       |
| ------------------------------- | ------------------- | --------------------------------------------------------------------------------------------- |
| `riders:locations`              | GEO (Sorted Set)    | Active online rider coordinates (`GEOADD lng lat riderId` / `GEOSEARCH ... ASC`)              |
| `riders:last_seen`              | Sorted Set          | Last GPS ping epoch ms (`ZRANGEBYSCORE` for `> 60s` offline sweep)                            |
| `riders:status`                 | Hash                | `ONLINE` / `OFFLINE` lookup (`HMGET`)                                                         |
| `rider:meta:<riderId>`          | String JSON (3600s) | `lat`, `lng`, `heading`, `speed`, `updatedAt` (reads fall back to legacy Hash on `WRONGTYPE`) |
| `riders:offline_sweep:lock`     | String (`PX NX`)    | Distributed lock for `riderPresence.worker.js`                                                |
| `dispatch:order:lock:<orderId>` | String (`PX NX`)    | Distributed lock preventing concurrent dispatch of the same order                             |
| `dispatch:ready_recovery:lock`  | String (`PX NX`)    | Distributed lock preventing overlapping `READY`-order recovery sweeps                         |
| `tracking:order:<orderId>`      | Pub/Sub Channel     | Live SSE fan-out across API replicas                                                          |
| `bull:order-dispatch:*`         | BullMQ              | Async dispatch jobs & retries (`noeviction` policy verified on Redis Cloud)                   |
| `bull:offer-expiry:*`           | BullMQ              | Delayed 30s offer expiration jobs                                                             |

---

## 6. Architectural Trade-Offs

| Decision                                               | Benefit                                                                  | Trade-Off                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| **In-process workers (`RUN_WORKERS_IN_PROCESS=true`)** | Enables ₹0 single-service deployment on Render Free.                     | API and workers share one container's CPU/RAM; scaling independently requires separating them. |
| **Atomic Lua GPS update (`ZSCORE` + 4 writes)**        | Cuts write ops from 6 → 4 (**−33%**) and blocks out-of-order overwrites. | Still counts as 5 Redis commands per ping against free-tier `100 ops/sec` caps.                |
| **Haversine × `1.35` ETA provider**                    | Zero paid routing-API cost; pluggable provider interface.                | Approximate distance/time; does not reflect live traffic or road closures.                     |
| **Fetch-based SSE with `Authorization` header**        | Keeps JWTs out of URL query strings and server access logs.              | Custom stream client instead of native browser `EventSource`.                                  |
| **`localStorage` JWT persistence**                     | Simple cross-origin setup between Vercel and Render.                     | More exposed to XSS than `HttpOnly; Secure; SameSite` cookies.                                 |
| **In-memory stress adapter**                           | Deterministic, fast concurrency verification without live DB mutations.  | Does not measure real network RTT, Atlas M0 IOPS, or Redis Cloud Free rate caps.               |

---

## 7. Known Limitations

- **No real payment gateway (assessment simulation only):** Payment confirmation uses HMAC-SHA256 webhooks (`provider: "MOCK_GATEWAY"`), an optional feature-flagged checkout UI (`ENABLE_MOCK_PAYMENT_DEMO=false` by default in production), and a loopback-only dev simulator (`scripts/simulate-payment.js`). No real money is charged.
- **Automated vs. live verification:** Current local automated suites pass (`15/15` backend Jest suites / `149/149` tests; `34/34` frontend unit tests) plus an isolated in-memory lifecycle E2E script, but live authenticated mutations (payment, GPS, dispatch, SSE) were not executed against production.
- **Redis Pub/Sub fallback scope:** In-process `broadcastLocal()` protects single-instance SSE clients during transient Redis Pub/Sub outages, but multi-instance fan-out still requires healthy Redis Pub/Sub.
- **Render Free cold starts & latency:** Idle services sleep (~15–30s cold start); cross-region Atlas/Redis round trips measured ~`230 ms`.
- **Redis Cloud Free tier limits:** `30 MB` RAM, `30` max connections, and `100 ops/sec` ceiling.
- **SSE reconnect history:** Reconnecting clients with `Last-Event-ID` receive an acknowledgement and a fresh snapshot rather than replaying historical missed events.
- **Admin fleet & analytics endpoints:** `GET /api/riders` and `GET /api/admin/metrics` are not yet implemented.
- **Evaluation endpoint safety:** `POST /api/eval/actors` must remain disabled (`ENABLE_EVAL_ENDPOINT=false`) outside authorized grading windows.
