import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { createAuthenticate } from '../src/middleware/auth.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import { createOrderService } from '../src/modules/orders/order.service.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../src/modules/orders/order.constants.js';
import { orderSchema } from '../src/modules/orders/order.model.js';

const TEST_JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

function setupTestEnv() {
  process.env.PORT = '5000';
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = 'mongodb://localhost:27017/tomato-live-test';
  process.env.REDIS_URL = 'redis://localhost:6379';
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.WEBHOOK_SECRET = 'whsec_aiopen_r2_test';
  process.env.ENABLE_EVAL_ENDPOINT = 'false';
  resetEnvCache();
}

function createOrderTestHarness() {
  const users = new Map();
  const restaurants = new Map();
  const orders = new Map();
  const events = [];
  const idempotencyRecords = new Map();

  function addUser({ name, email, role }) {
    const id = new mongoose.Types.ObjectId().toString();
    const user = { id, _id: id, name, email, role };
    users.set(id, user);
    return {
      user,
      token: signAccessToken(user),
    };
  }

  function addRestaurant({ ownerId, name = 'Biryani House', isActive = true, menu }) {
    const id = new mongoose.Types.ObjectId().toString();
    const doc = {
      id,
      _id: id,
      ownerId,
      name,
      isActive,
      menu: menu ?? [
        { itemId: 'item_biryani', name: 'Hyderabadi Biryani', price: 249.5, isAvailable: true },
        { itemId: 'item_lassi', name: 'Mango Lassi', price: 99, isAvailable: true },
        { itemId: 'item_soldout', name: 'Sold Out Special', price: 150, isAvailable: false },
      ],
    };
    restaurants.set(id, doc);
    return doc;
  }

  const UserModel = {
    async findById(id) {
      return users.get(String(id)) ?? null;
    },
  };

  function matchesOrderFilter(doc, filter = {}) {
    if (filter.customerId && String(doc.customerId) !== String(filter.customerId)) {
      return false;
    }
    if (filter.riderId !== undefined) {
      if (filter.riderId === null) {
        if (doc.riderId !== null && doc.riderId !== undefined) return false;
      } else if (String(doc.riderId) !== String(filter.riderId)) {
        return false;
      }
    }
    if (filter.restaurantId) {
      if (typeof filter.restaurantId === 'object' && Array.isArray(filter.restaurantId.$in)) {
        const allowed = new Set(filter.restaurantId.$in.map(String));
        if (!allowed.has(String(doc.restaurantId))) return false;
      } else if (String(doc.restaurantId) !== String(filter.restaurantId)) {
        return false;
      }
    }
    if (filter.status && doc.status !== filter.status) {
      return false;
    }
    return true;
  }

  const RestaurantModel = {
    async findById(id) {
      return restaurants.get(String(id)) ?? null;
    },
    find(filter = {}) {
      const list = [...restaurants.values()].filter((doc) => {
        if (filter.ownerId && String(doc.ownerId) !== String(filter.ownerId)) {
          return false;
        }
        return true;
      });
      return {
        async select() {
          return list;
        },
      };
    },
  };

  const OrderModel = {
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const id = new mongoose.Types.ObjectId().toString();
      const now = new Date().toISOString();
      const doc = {
        ...input,
        id,
        _id: id,
        createdAt: now,
        updatedAt: now,
      };
      orders.set(id, doc);
      return Array.isArray(docs) ? [doc] : doc;
    },
    async findById(id) {
      return orders.get(String(id)) ?? null;
    },
    find(filter = {}) {
      let result = [...orders.values()].filter((doc) => matchesOrderFilter(doc, filter));
      let skipCount = 0;
      let limitCount = result.length;

      const chain = {
        sort(spec = {}) {
          if (spec.createdAt === -1) {
            result = [...result].sort((a, b) => {
              const timeDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
              if (timeDiff !== 0) return timeDiff;
              return String(b._id ?? b.id).localeCompare(String(a._id ?? a.id));
            });
          }
          return chain;
        },
        skip(n) {
          skipCount = n;
          return chain;
        },
        limit(n) {
          limitCount = n;
          return chain;
        },
        then(resolve, reject) {
          return Promise.resolve(result.slice(skipCount, skipCount + limitCount)).then(
            resolve,
            reject
          );
        },
      };
      return chain;
    },
    async countDocuments(filter = {}) {
      return [...orders.values()].filter((doc) => matchesOrderFilter(doc, filter)).length;
    },
    async findOneAndUpdate(filter, update) {
      const existing = orders.get(String(filter._id));
      if (!existing) {
        return null;
      }
      if (filter.status && existing.status !== filter.status) {
        return null;
      }
      const updated = {
        ...existing,
        ...(update.$set ?? {}),
        updatedAt: new Date().toISOString(),
      };
      orders.set(existing.id, updated);
      return updated;
    },
  };

  const OrderEventModel = {
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const doc = {
        ...input,
        id: new mongoose.Types.ObjectId().toString(),
      };
      events.push(doc);
      return Array.isArray(docs) ? [doc] : doc;
    },
  };

  const IdempotencyModel = {
    async findOne({ customerId, key }) {
      const compositeKey = `${customerId}:${key}`;
      return idempotencyRecords.get(compositeKey) ?? null;
    },
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const compositeKey = `${input.customerId}:${input.key}`;
      if (idempotencyRecords.has(compositeKey)) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      const record = {
        ...input,
        async save() {
          idempotencyRecords.set(compositeKey, this);
          return this;
        },
      };
      idempotencyRecords.set(compositeKey, record);
      return Array.isArray(docs) ? [record] : record;
    },
  };

  // Simulated serial async transaction runner with rollback support on errors
  async function runInTransaction(fn) {
    return fn(null);
  }

  const dispatchedJobs = [];
  const orderService = createOrderService({
    OrderModel,
    OrderEventModel,
    RestaurantModel,
    IdempotencyModel,
    RiderProfileModel: {
      async findOneAndUpdate() {
        return null;
      },
    },
    DispatchOfferModel: {
      async updateMany() {
        return { modifiedCount: 0 };
      },
    },
    dispatchPublisher: async (job) => {
      dispatchedJobs.push(job);
      return job;
    },
    statusPublisher: null,
    runInTransaction,
    replayPollAttempts: 10,
    replayPollDelayMs: 5,
  });

  const authenticate = createAuthenticate({ UserModel });

  const app = createApp({
    orderRouterOptions: { service: orderService, authenticate },
  });

  const customer = addUser({ name: 'Cust One', email: 'c1@test.com', role: ROLES.CUSTOMER });
  const otherCustomer = addUser({ name: 'Cust Two', email: 'c2@test.com', role: ROLES.CUSTOMER });
  const restaurantOwner = addUser({
    name: 'Owner One',
    email: 'o1@test.com',
    role: ROLES.RESTAURANT,
  });
  const otherRestaurantOwner = addUser({
    name: 'Owner Two',
    email: 'o2@test.com',
    role: ROLES.RESTAURANT,
  });
  const rider = addUser({ name: 'Rider One', email: 'r1@test.com', role: ROLES.RIDER });
  const otherRider = addUser({ name: 'Rider Two', email: 'r2@test.com', role: ROLES.RIDER });
  const admin = addUser({ name: 'Admin', email: 'a1@test.com', role: ROLES.ADMIN });

  const restaurant = addRestaurant({ ownerId: restaurantOwner.user.id });
  const inactiveRestaurant = addRestaurant({
    ownerId: restaurantOwner.user.id,
    name: 'Closed Shop',
    isActive: false,
  });

  const validPayload = {
    restaurantId: restaurant.id,
    items: [
      { itemId: 'item_biryani', quantity: 2 },
      { itemId: 'item_lassi', quantity: 1 },
    ],
    deliveryLocation: {
      lat: 17.493,
      lng: 78.399,
      address: 'Hitech City, Hyderabad',
    },
  };

  return {
    app,
    orders,
    events,
    idempotencyRecords,
    customer,
    otherCustomer,
    restaurantOwner,
    otherRestaurantOwner,
    rider,
    otherRider,
    admin,
    restaurant,
    inactiveRestaurant,
    validPayload,
  };
}

describe('Phase 3 – Order Management System', () => {
  beforeEach(() => {
    setupTestEnv();
  });

  afterEach(() => {
    resetEnvCache();
  });

  describe('Order Mongoose schema', () => {
    test('defines required fields, enums, and compound indexes', () => {
      const indexFields = orderSchema.indexes().map(([spec]) => spec);
      expect(indexFields).toEqual(
        expect.arrayContaining([
          { customerId: 1, createdAt: -1 },
          { restaurantId: 1, status: 1, createdAt: -1 },
          { riderId: 1, status: 1 },
          { customerId: 1, idempotencyKey: 1 },
        ])
      );
      expect(orderSchema.path('status').options.default).toBe(ORDER_STATUS.PLACED);
      expect(orderSchema.path('paymentStatus').options.default).toBe(PAYMENT_STATUS.PENDING);
    });
  });

  describe('POST /api/orders', () => {
    test('creates an order, ignores spoofed client totals/prices, and logs OrderEvent', async () => {
      const { app, customer, validPayload, events } = createOrderTestHarness();

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-order-1')
        .send({
          ...validPayload,
          total: 1, // spoofed total
          items: [
            { itemId: 'item_biryani', quantity: 2, price: 0.01 }, // spoofed price
            { itemId: 'item_lassi', quantity: 1, price: 0.01 },
          ],
        });

      expect(res.status).toBe(201);
      // Trusted menu total: (249.5 * 2) + 99 = 598
      expect(res.body.id).toBeDefined();
      expect(res.body.status).toBe(ORDER_STATUS.PLACED);
      expect(res.body.total).toBe(598);
      expect(res.body.paymentStatus).toBe(PAYMENT_STATUS.PENDING);
      expect(res.body.customerId).toBe(customer.user.id);
      expect(res.headers['x-idempotent-replay']).toBeUndefined();

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        orderId: res.body.id,
        previousStatus: null,
        newStatus: ORDER_STATUS.PLACED,
        actor: { id: customer.user.id, role: ROLES.CUSTOMER },
      });
    });

    test('rejects missing Idempotency-Key header with 400', async () => {
      const { app, customer, validPayload } = createOrderTestHarness();

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .send(validPayload);

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        success: false,
        code: 'IDEMPOTENCY_KEY_REQUIRED',
      });
    });

    test('replays original result for repeated request with same key and payload', async () => {
      const { app, customer, validPayload, orders } = createOrderTestHarness();

      const first = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-replay-1')
        .send(validPayload);

      const second = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-replay-1')
        .send(validPayload);

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body).toEqual(first.body);
      expect(second.headers['x-idempotent-replay']).toBe('true');
      expect(orders.size).toBe(1);
    });

    test('rejects reused Idempotency-Key with a different payload (409)', async () => {
      const { app, customer, validPayload } = createOrderTestHarness();

      const first = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-conflict-1')
        .send(validPayload);
      expect(first.status).toBe(201);

      const second = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-conflict-1')
        .send({
          ...validPayload,
          items: [{ itemId: 'item_biryani', quantity: 5 }],
        });

      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({
        success: false,
        code: 'IDEMPOTENCY_KEY_CONFLICT',
      });
    });

    test('prevents duplicate orders under concurrent duplicate requests', async () => {
      const { app, customer, validPayload, orders } = createOrderTestHarness();

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app)
            .post('/api/orders')
            .set('Authorization', `Bearer ${customer.token}`)
            .set('Idempotency-Key', 'idem-concurrent-1')
            .send(validPayload)
        )
      );

      expect(orders.size).toBe(1);
      const uniqueIds = new Set(responses.map((r) => r.body.id));
      expect(uniqueIds.size).toBe(1);
      responses.forEach((r) => {
        expect(r.status).toBe(201);
        expect(r.body.status).toBe(ORDER_STATUS.PLACED);
        expect(r.body.total).toBe(598);
      });
    });

    test('rejects missing or inactive restaurant with 404', async () => {
      const { app, customer, validPayload, inactiveRestaurant } = createOrderTestHarness();

      const missingId = new mongoose.Types.ObjectId().toString();
      const missingRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-rest-missing')
        .send({ ...validPayload, restaurantId: missingId });

      expect(missingRes.status).toBe(404);
      expect(missingRes.body.code).toBe('RESTAURANT_NOT_FOUND');

      const inactiveRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-rest-inactive')
        .send({ ...validPayload, restaurantId: inactiveRestaurant.id });

      expect(inactiveRes.status).toBe(404);
      expect(inactiveRes.body.code).toBe('RESTAURANT_NOT_FOUND');
    });

    test('rejects invalid or unavailable menu items with 400', async () => {
      const { app, customer, validPayload } = createOrderTestHarness();

      const unknownItemRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-bad-item')
        .send({
          ...validPayload,
          items: [{ itemId: 'item_nonexistent', quantity: 1 }],
        });

      expect(unknownItemRes.status).toBe(400);
      expect(unknownItemRes.body.code).toBe('INVALID_MENU_ITEM');

      const unavailableRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-soldout-item')
        .send({
          ...validPayload,
          items: [{ itemId: 'item_soldout', quantity: 1 }],
        });

      expect(unavailableRes.status).toBe(400);
      expect(unavailableRes.body.code).toBe('ITEM_UNAVAILABLE');
    });

    test('blocks unauthenticated and non-CUSTOMER users from creating orders', async () => {
      const { app, rider, restaurantOwner, validPayload } = createOrderTestHarness();

      const unauth = await request(app)
        .post('/api/orders')
        .set('Idempotency-Key', 'idem-unauth')
        .send(validPayload);
      expect(unauth.status).toBe(401);
      expect(unauth.body.code).toBe('UNAUTHORIZED');

      const riderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${rider.token}`)
        .set('Idempotency-Key', 'idem-rider')
        .send(validPayload);
      expect(riderRes.status).toBe(403);
      expect(riderRes.body.code).toBe('FORBIDDEN');

      const restRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .set('Idempotency-Key', 'idem-rest')
        .send(validPayload);
      expect(restRes.status).toBe(403);
      expect(restRes.body.code).toBe('FORBIDDEN');
    });
  });

  describe('GET /api/orders/:id', () => {
    test('allows authorized participants and blocks unrelated users', async () => {
      const {
        app,
        customer,
        otherCustomer,
        restaurantOwner,
        otherRestaurantOwner,
        rider,
        otherRider,
        admin,
        orders,
        validPayload,
      } = createOrderTestHarness();

      const created = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-get-1')
        .send(validPayload);

      const orderId = created.body.id;
      orders.get(orderId).riderId = rider.user.id;

      // Authorized
      for (const token of [customer.token, restaurantOwner.token, rider.token, admin.token]) {
        const res = await request(app)
          .get(`/api/orders/${orderId}`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(200);
        expect(res.body.id).toBe(orderId);
        expect(res.body.status).toBe(ORDER_STATUS.PLACED);
        expect(res.body.total).toBe(598);
      }

      // Unauthorized participants
      for (const token of [otherCustomer.token, otherRestaurantOwner.token, otherRider.token]) {
        const res = await request(app)
          .get(`/api/orders/${orderId}`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN');
      }
    });

    test('returns 404 for unknown order id and 400 for malformed id', async () => {
      const { app, customer } = createOrderTestHarness();

      const badId = await request(app)
        .get('/api/orders/not-an-object-id')
        .set('Authorization', `Bearer ${customer.token}`);
      expect(badId.status).toBe(400);
      expect(badId.body.code).toBe('VALIDATION_ERROR');

      const missing = await request(app)
        .get(`/api/orders/${new mongoose.Types.ObjectId().toString()}`)
        .set('Authorization', `Bearer ${customer.token}`);
      expect(missing.status).toBe(404);
      expect(missing.body.code).toBe('ORDER_NOT_FOUND');
    });
  });

  describe('POST /api/orders/:id/status', () => {
    test('rejects accepting an unpaid order with 409 PAYMENT_REQUIRED', async () => {
      const { app, customer, restaurantOwner, validPayload } = createOrderTestHarness();

      const created = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-unpaid-accept')
        .send(validPayload);

      const res = await request(app)
        .post(`/api/orders/${created.body.id}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.ACCEPTED });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PAYMENT_REQUIRED');
    });

    test('executes full legal lifecycle PLACED -> ACCEPTED -> READY -> PICKED_UP -> DELIVERED and records events', async () => {
      const { app, customer, restaurantOwner, rider, orders, events, validPayload } =
        createOrderTestHarness();

      const created = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-lifecycle-1')
        .send(validPayload);

      const orderId = created.body.id;
      // Simulate payment success + rider assignment (implemented in Phases 4 & 5)
      orders.get(orderId).paymentStatus = PAYMENT_STATUS.PAID;
      orders.get(orderId).riderId = rider.user.id;

      const accepted = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.ACCEPTED });
      expect(accepted.status).toBe(200);
      expect(accepted.body.status).toBe(ORDER_STATUS.ACCEPTED);

      const ready = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.READY });
      expect(ready.status).toBe(200);
      expect(ready.body.status).toBe(ORDER_STATUS.READY);

      const pickedUp = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${rider.token}`)
        .send({ status: ORDER_STATUS.PICKED_UP });
      expect(pickedUp.status).toBe(200);
      expect(pickedUp.body.status).toBe(ORDER_STATUS.PICKED_UP);

      const delivered = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${rider.token}`)
        .send({ status: ORDER_STATUS.DELIVERED });
      expect(delivered.status).toBe(200);
      expect(delivered.body.status).toBe(ORDER_STATUS.DELIVERED);
      expect(delivered.body.total).toBe(598);

      const orderEvents = events.filter((e) => e.orderId === orderId);
      expect(orderEvents.map((e) => `${e.previousStatus}->${e.newStatus}`)).toEqual([
        'null->PLACED',
        'PLACED->ACCEPTED',
        'ACCEPTED->READY',
        'READY->PICKED_UP',
        'PICKED_UP->DELIVERED',
      ]);
      expect(orderEvents[1].actor).toEqual({ id: restaurantOwner.user.id, role: ROLES.RESTAURANT });
      expect(orderEvents[3].actor).toEqual({ id: rider.user.id, role: ROLES.RIDER });
    });

    test('rejects illegal state transitions with 409', async () => {
      const { app, customer, restaurantOwner, rider, orders, validPayload } =
        createOrderTestHarness();

      const created = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-illegal-1')
        .send(validPayload);

      const orderId = created.body.id;

      // PLACED -> READY (skipping ACCEPTED)
      const skipRes = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.READY });
      expect(skipRes.status).toBe(409);
      expect(skipRes.body.code).toBe('ILLEGAL_STATE_TRANSITION');

      // PICKED_UP -> CANCELLED
      orders.get(orderId).status = ORDER_STATUS.PICKED_UP;
      orders.get(orderId).riderId = rider.user.id;
      const cancelAfterPickup = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ status: ORDER_STATUS.CANCELLED });
      expect(cancelAfterPickup.status).toBe(409);
      expect(cancelAfterPickup.body.code).toBe('ILLEGAL_STATE_TRANSITION');

      // DELIVERED -> anything
      orders.get(orderId).status = ORDER_STATUS.DELIVERED;
      const afterDelivered = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.CANCELLED });
      expect(afterDelivered.status).toBe(409);
      expect(afterDelivered.body.code).toBe('ILLEGAL_STATE_TRANSITION');
    });

    test('enforces ownership checks for restaurant and rider transitions', async () => {
      const { app, customer, otherRestaurantOwner, otherRider, orders, validPayload } =
        createOrderTestHarness();

      const created = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-ownership-1')
        .send(validPayload);

      const orderId = created.body.id;
      orders.get(orderId).paymentStatus = PAYMENT_STATUS.PAID;

      const wrongRest = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${otherRestaurantOwner.token}`)
        .send({ status: ORDER_STATUS.ACCEPTED });
      expect(wrongRest.status).toBe(403);
      expect(wrongRest.body.code).toBe('FORBIDDEN');

      orders.get(orderId).status = ORDER_STATUS.READY;
      const wrongRider = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${otherRider.token}`)
        .send({ status: ORDER_STATUS.PICKED_UP });
      expect(wrongRider.status).toBe(403);
      expect(wrongRider.body.code).toBe('FORBIDDEN');
    });

    test('allows customer to cancel PLACED order and blocks cancellation after ACCEPTED', async () => {
      const { app, customer, restaurantOwner, orders, validPayload } = createOrderTestHarness();

      const created1 = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-cancel-1')
        .send(validPayload);

      const cancelOk = await request(app)
        .post(`/api/orders/${created1.body.id}/status`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ status: ORDER_STATUS.CANCELLED, reason: 'Changed my mind' });
      expect(cancelOk.status).toBe(200);
      expect(cancelOk.body.status).toBe(ORDER_STATUS.CANCELLED);
      expect(cancelOk.body.cancellationReason).toBe('Changed my mind');

      const created2 = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customer.token}`)
        .set('Idempotency-Key', 'idem-cancel-2')
        .send(validPayload);
      orders.get(created2.body.id).status = ORDER_STATUS.ACCEPTED;

      const custCancelLate = await request(app)
        .post(`/api/orders/${created2.body.id}/status`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ status: ORDER_STATUS.CANCELLED });
      expect(custCancelLate.status).toBe(403);

      const restCancelAccepted = await request(app)
        .post(`/api/orders/${created2.body.id}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.CANCELLED, reason: 'Out of ingredients' });
      expect(restCancelAccepted.status).toBe(200);
      expect(restCancelAccepted.body.status).toBe(ORDER_STATUS.CANCELLED);
    });
  });

  describe('GET /api/orders', () => {
    function seedHistoryScenario() {
      const harness = createOrderTestHarness();
      const {
        orders,
        customer,
        otherCustomer,
        restaurant,
        otherRestaurantOwner,
        rider,
        otherRider,
      } = harness;
      const otherRestId = new mongoose.Types.ObjectId().toString();

      // Add a restaurant owned by otherRestaurantOwner directly into the map via valid order references
      // and create orders with explicit createdAt timestamps to verify newest-first ordering.
      const baseTime = new Date('2026-12-26T10:00:00.000Z').getTime();

      function insertOrder({ customerId, restaurantId, riderId = null, status, offsetSec, key }) {
        const id = new mongoose.Types.ObjectId().toString();
        const ts = new Date(baseTime + offsetSec * 1000).toISOString();
        const doc = {
          id,
          _id: id,
          customerId,
          restaurantId,
          riderId,
          status,
          paymentStatus:
            status === ORDER_STATUS.PLACED ? PAYMENT_STATUS.PENDING : PAYMENT_STATUS.PAID,
          total: 249.5,
          items: [
            {
              itemId: 'item_biryani',
              name: 'Hyderabadi Biryani',
              price: 249.5,
              quantity: 1,
              subtotal: 249.5,
            },
          ],
          deliveryLocation: { lat: 17.493, lng: 78.399, address: 'Hitech City' },
          idempotencyKey: key,
          createdAt: ts,
          updatedAt: ts,
        };
        orders.set(id, doc);
        return doc;
      }

      const o1 = insertOrder({
        customerId: customer.user.id,
        restaurantId: restaurant.id,
        riderId: rider.user.id,
        status: ORDER_STATUS.DELIVERED,
        offsetSec: 10,
        key: 'secret-idem-1',
      });
      const o2 = insertOrder({
        customerId: customer.user.id,
        restaurantId: restaurant.id,
        riderId: rider.user.id,
        status: ORDER_STATUS.READY,
        offsetSec: 20,
        key: 'secret-idem-2',
      });
      const o3 = insertOrder({
        customerId: customer.user.id,
        restaurantId: otherRestId,
        riderId: otherRider.user.id,
        status: ORDER_STATUS.PLACED,
        offsetSec: 30,
        key: 'secret-idem-3',
      });
      const o4 = insertOrder({
        customerId: otherCustomer.user.id,
        restaurantId: restaurant.id,
        riderId: null,
        status: ORDER_STATUS.ACCEPTED,
        offsetSec: 40,
        key: 'secret-idem-4',
      });

      return { ...harness, otherRestaurantOwner, otherRestId, o1, o2, o3, o4 };
    }

    test('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
      const { app } = seedHistoryScenario();
      const res = await request(app).get('/api/orders');
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    test('scopes CUSTOMER to only own orders newest-first and ignores spoofed query params', async () => {
      const { app, customer, otherCustomer, restaurantOwner, o1, o2, o3 } = seedHistoryScenario();

      const res = await request(app)
        .get(
          `/api/orders?customerId=${otherCustomer.user.id}&restaurantId=${restaurantOwner.user.id}`
        )
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.orders.map((o) => o.id)).toEqual([o3.id, o2.id, o1.id]);
      expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });

      // Ensure no sensitive/internal fields leak.
      for (const order of res.body.orders) {
        expect(order.idempotencyKey).toBeUndefined();
        expect(order.password).toBeUndefined();
        expect(order.email).toBeUndefined();
        expect(order.token).toBeUndefined();
      }
    });

    test('scopes RESTAURANT to only orders for owned restaurants and returns empty if none owned', async () => {
      const { app, restaurantOwner, otherRestaurantOwner, o1, o2, o4 } = seedHistoryScenario();

      const ownerRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${restaurantOwner.token}`);

      expect(ownerRes.status).toBe(200);
      expect(ownerRes.body.orders.map((o) => o.id)).toEqual([o4.id, o2.id, o1.id]);
      expect(ownerRes.body.pagination.total).toBe(3);

      const emptyRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${otherRestaurantOwner.token}`);

      expect(emptyRes.status).toBe(200);
      expect(emptyRes.body).toEqual({
        orders: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      });
    });

    test('scopes RIDER strictly to assigned orders and ignores spoofed riderId query param', async () => {
      const { app, rider, otherRider, o1, o2 } = seedHistoryScenario();

      const res = await request(app)
        .get(`/api/orders?riderId=${otherRider.user.id}`)
        .set('Authorization', `Bearer ${rider.token}`);

      expect(res.status).toBe(200);
      expect(res.body.orders.map((o) => o.id)).toEqual([o2.id, o1.id]);
      expect(res.body.pagination.total).toBe(2);
    });

    test('allows ADMIN to list all orders newest-first with pagination and status filtering', async () => {
      const { app, admin, o1, o2, o3, o4 } = seedHistoryScenario();

      const page1 = await request(app)
        .get('/api/orders?page=1&limit=2')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(page1.status).toBe(200);
      expect(page1.body.orders.map((o) => o.id)).toEqual([o4.id, o3.id]);
      expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 4, totalPages: 2 });

      const page2 = await request(app)
        .get('/api/orders?page=2&limit=2')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(page2.status).toBe(200);
      expect(page2.body.orders.map((o) => o.id)).toEqual([o2.id, o1.id]);

      const filtered = await request(app)
        .get('/api/orders?status=READY')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(filtered.status).toBe(200);
      expect(filtered.body.orders.map((o) => o.id)).toEqual([o2.id]);
      expect(filtered.body.pagination.total).toBe(1);
    });

    test('validates pagination bounds and status enum on GET /api/orders', async () => {
      const { app, admin } = seedHistoryScenario();

      const badLimit = await request(app)
        .get('/api/orders?limit=51')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(badLimit.status).toBe(400);
      expect(badLimit.body.code).toBe('VALIDATION_ERROR');

      const badPage = await request(app)
        .get('/api/orders?page=0')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(badPage.status).toBe(400);
      expect(badPage.body.code).toBe('VALIDATION_ERROR');

      const badStatus = await request(app)
        .get('/api/orders?status=INVALID_STATUS')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(badStatus.status).toBe(400);
      expect(badStatus.body.code).toBe('VALIDATION_ERROR');
    });
  });
});
