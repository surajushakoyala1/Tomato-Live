# Tomato Live – System Architecture

## Overview

Tomato Live is structured as a **modular monolith** with **separately executable background workers**. Every domain module encapsulates its own models, validators, services, controllers, and routes while sharing centralized infrastructure (`config`, `middleware`, `queues`, `realtime`, `utils`).

## Runtime Processes

| Process                   | Entry Point                           | Role                                                                                                  |
| ------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **API Server**            | `src/server.js`                       | Express HTTP API, SSE tracking gateway (shared Redis Pub/Sub subscriber), BullMQ job producer         |
| **Dispatch Worker**       | `src/workers/dispatch.worker.js`      | Consumes `order-dispatch` jobs, queries Redis GEO, selects nearest eligible rider, creates 30s offers |
| **Offer Expiry Worker**   | `src/workers/offerExpiry.worker.js`   | Consumes delayed 30s `offer-expiry` jobs and runs periodic recovery sweeps for expired pending offers |
| **Rider Presence Worker** | `src/workers/riderPresence.worker.js` | Distributed-lock guarded sweep marking riders silent > 60s as `OFFLINE` via atomic Lua script         |

## High-Level Data Flow

```mermaid
flowchart LR
  Customer["Customer Client"] -->|"POST /api/orders"| API["Express API Server"]
  Customer -->|"GET /api/orders/:id/track (SSE)"| API
  Customer -->|"POST /api/support/ask"| API
  Gateway["Payment Gateway"] -->|"POST /api/payments/webhook"| API
  Restaurant["Restaurant Client"] -->|"POST /api/orders/:id/status"| API
  Rider["Rider App"] -->|"POST /api/riders/:id/location"| API
  Rider -->|"GET/POST /api/riders/:id/offers"| API

  API -->|"ACID Transactions"| Mongo[("MongoDB Atlas")]
  API -->|"GEOADD / PubSub Publish"| Redis[("Redis")]
  API -->|"Enqueue READY job"| Queue["BullMQ Queues"]

  Queue --> DispatchW["Dispatch Worker"]
  Queue --> ExpiryW["Offer Expiry Worker"]
  DispatchW --> Redis
  DispatchW --> Mongo
  ExpiryW --> Mongo
  ExpiryW --> Queue

  PresenceW["Rider Presence Worker"] -->|"Atomic Lua Sweep"| Redis
  Redis -->|"PSUBSCRIBE tracking:order:*"| API
  API -->|"Grounded Tool Calls"| Gemini["Gemini API"]
```

## Key Architectural Decisions

1. **Zero dispatch work inside HTTP handlers:** Transitioning an order to `READY` commits atomically to MongoDB and enqueues a BullMQ job afterward.
2. **High-frequency GPS kept out of MongoDB:** Rider pings execute in a single Redis pipeline (`GEOADD`, `ZADD`, `HSET`, `EXPIRE`). MongoDB stores only durable capacity state (`RiderProfile`).
3. **One shared Redis Pub/Sub subscriber per API instance:** `trackingGateway.js` uses `PSUBSCRIBE tracking:order:*` so thousands of SSE clients fan out from a single subscriber connection across horizontally scaled API replicas.
4. **Raw body isolation:** Global JSON/URL-encoded parsers explicitly skip `/api/payments/webhook`, ensuring `express.raw()` feeds exact bytes into HMAC-SHA256 `crypto.timingSafeEqual` verification before JSON parsing.
5. **Defense in depth for concurrency:** Combines Redis distributed locks, MongoDB ACID transactions, atomic conditional updates (`$expr`), and partial unique database indexes.
