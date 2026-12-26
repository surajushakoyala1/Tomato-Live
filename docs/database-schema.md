# Tomato Live – Database Schema & Redis Key Design

## MongoDB Collections

### 1. `users` (`src/modules/auth/user.model.js`)

| Field        | Type   | Notes                                                        |
| ------------ | ------ | ------------------------------------------------------------ |
| `name`       | String | Required, 2–100 chars                                        |
| `email`      | String | Required, unique, lowercased, indexed                        |
| `password`   | String | Bcrypt hash (10 rounds), `select: false`, stripped from JSON |
| `role`       | String | `CUSTOMER \| RESTAURANT \| RIDER \| ADMIN`, indexed          |
| `timestamps` | Date   | `createdAt`, `updatedAt`                                     |

### 2. `restaurants` (`src/modules/restaurants/restaurant.model.js`)

| Field      | Type          | Notes                                                                          |
| ---------- | ------------- | ------------------------------------------------------------------------------ |
| `ownerId`  | ObjectId      | Ref `User`, indexed                                                            |
| `name`     | String        | Required                                                                       |
| `isActive` | Boolean       | Default `true`, indexed                                                        |
| `location` | GeoJSON Point | Optional `{ type: 'Point', coordinates: [lng, lat] }`, sparse `2dsphere` index |
| `menu`     | Array         | Embedded trusted items `{ itemId, name, price, isAvailable }`                  |

### 3. `orders` (`src/modules/orders/order.model.js`)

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

**Indexes:** `{ customerId, createdAt: -1 }`, `{ restaurantId, status, createdAt: -1 }`, `{ riderId, status }`, `{ status, paymentStatus, createdAt }`, unique sparse `{ customerId, idempotencyKey }`.

### 4. `orderevents` (`src/modules/orders/orderEvent.model.js`)

| Field            | Type           | Notes                                                                 |
| ---------------- | -------------- | --------------------------------------------------------------------- |
| `orderId`        | ObjectId       | Ref `Order`, indexed                                                  |
| `previousStatus` | String \| null | Status before event                                                   |
| `newStatus`      | String         | Status after event                                                    |
| `actor`          | Object         | `{ id, role }` (`CUSTOMER \| RESTAURANT \| RIDER \| ADMIN \| SYSTEM`) |
| `timestamp`      | Date           | Indexed with `orderId`                                                |
| `metadata`       | Mixed          | Event-specific audit payload                                          |

**Indexes:** `{ orderId: 1, timestamp: 1 }`.

### 5. `idempotencyrecords` (`src/modules/orders/idempotencyRecord.model.js`)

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

### 6. `payments` (`src/modules/payments/payment.model.js`)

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

### 7. `webhookevents` (`src/modules/payments/webhookEvent.model.js`)

| Field                | Type   | Notes                                    |
| -------------------- | ------ | ---------------------------------------- |
| `providerEventId`    | String | Unique                                   |
| `eventType`          | String | Indexed                                  |
| `orderId`            | String | Indexed                                  |
| `signatureTimestamp` | Number | Verified Unix seconds from `X-Signature` |
| `payloadHash`        | String | SHA-256 of exact raw body                |
| `status`             | String | `PROCESSING \| PROCESSED \| FAILED`      |

### 8. `riderprofiles` (`src/modules/riders/riderProfile.model.js`)

| Field          | Type     | Notes                                                   |
| -------------- | -------- | ------------------------------------------------------- |
| `userId`       | ObjectId | Ref `User`, unique                                      |
| `capacity`     | Number   | Max concurrent active orders (`>= 1`)                   |
| `activeOrders` | Number   | Atomically maintained (`0 <= activeOrders <= capacity`) |
| `isAvailable`  | Boolean  | Indexed                                                 |

### 9. `dispatchoffers` (`src/modules/dispatch/dispatchOffer.model.js`)

| Field                                 | Type     | Notes                                                     |
| ------------------------------------- | -------- | --------------------------------------------------------- |
| `orderId`                             | ObjectId | Ref `Order`                                               |
| `riderId`                             | ObjectId | Ref `User`                                                |
| `status`                              | String   | `PENDING \| ACCEPTED \| REJECTED \| EXPIRED \| CANCELLED` |
| `distanceKm`                          | Number   | Distance at offer creation                                |
| `attempt`                             | Number   | Offer attempt sequence                                    |
| `searchRadiusKm`                      | Number   | Search radius used                                        |
| `offeredAt / expiresAt / respondedAt` | Date     | 30-second expiry window                                   |

**Critical Unique Indexes:**

- Unique `{ orderId: 1, riderId: 1 }` (never offers same order to same rider twice)
- Partial unique `{ orderId: 1 }` where `status: 'ACCEPTED'` (max 1 accepted offer per order)
- Partial unique `{ orderId: 1 }` where `status: 'PENDING'` (max 1 active pending offer per order)
- Lookup indexes: `{ riderId: 1, status: 1, expiresAt: 1 }`, `{ status: 1, expiresAt: 1 }`

---

## Redis Key Strategy

| Key / Pattern                   | Type             | Purpose                                                          |
| ------------------------------- | ---------------- | ---------------------------------------------------------------- |
| `riders:locations`              | GEO (Sorted Set) | Active online rider coordinates (`GEOADD lng lat riderId`)       |
| `riders:last_seen`              | Sorted Set       | Last GPS ping epoch ms (`ZRANGEBYSCORE` for > 60s offline sweep) |
| `riders:status`                 | Hash             | `ONLINE` / `OFFLINE` lookup (`HMGET`)                            |
| `rider:meta:<riderId>`          | Hash (TTL 3600s) | Last known `lat`, `lng`, `heading`, `speed`, `updatedAt`         |
| `riders:offline_sweep:lock`     | String (PX NX)   | Distributed lock for presence sweep                              |
| `dispatch:order:lock:<orderId>` | String (PX NX)   | Distributed lock preventing concurrent dispatch of same order    |
| `tracking:order:<orderId>`      | Pub/Sub Channel  | Live SSE fan-out across server instances                         |
| `bull:order-dispatch:*`         | BullMQ           | Async dispatch jobs & retries                                    |
| `bull:offer-expiry:*`           | BullMQ           | Delayed 30s offer expiration jobs                                |
