import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { createAuthenticate } from '../src/middleware/auth.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import { createRestaurantService } from '../src/modules/restaurants/restaurant.service.js';
import { createOrderService } from '../src/modules/orders/order.service.js';

function setupEnv() {
  process.env.PORT = '5000';
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = 'mongodb://localhost:27017/tomato-live-test';
  process.env.REDIS_URL = 'redis://localhost:6379';
  process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.WEBHOOK_SECRET = 'whsec_aiopen_r2_test';
  process.env.ENABLE_EVAL_ENDPOINT = 'false';
  resetEnvCache();
}

function createInMemoryRestaurantModel(seedDocs) {
  const docs = seedDocs.map((d) => ({ ...d }));

  function matchesFilter(doc, filter = {}) {
    if (filter.isActive !== undefined && doc.isActive !== filter.isActive) {
      return false;
    }
    if (filter.ownerId !== undefined && String(doc.ownerId) !== String(filter.ownerId)) {
      return false;
    }
    if (filter.name?.$regex) {
      const re = new RegExp(filter.name.$regex, filter.name.$options || '');
      if (!re.test(doc.name)) {
        return false;
      }
    }
    return true;
  }

  return {
    find(filter = {}) {
      let matched = docs.filter((d) => matchesFilter(d, filter));
      const chain = {
        sort() {
          matched = [...matched].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          return chain;
        },
        skip(n) {
          matched = matched.slice(n);
          return chain;
        },
        limit(n) {
          return Promise.resolve(matched.slice(0, n));
        },
      };
      return chain;
    },
    async countDocuments(filter = {}) {
      return docs.filter((d) => matchesFilter(d, filter)).length;
    },
    async findById(id) {
      return docs.find((d) => String(d._id ?? d.id) === String(id)) ?? null;
    },
  };
}

function createInMemoryOrderModel(initialOrders = []) {
  const orders = new Map();
  for (const ord of initialOrders) {
    orders.set(String(ord._id ?? ord.id), { ...ord });
  }

  function matchesFilter(doc, filter = {}) {
    if (
      filter.restaurantId !== undefined &&
      String(doc.restaurantId) !== String(filter.restaurantId)
    ) {
      return false;
    }
    if (filter.status !== undefined && doc.status !== filter.status) {
      return false;
    }
    return true;
  }

  return {
    _store: orders,
    async create([data]) {
      const id = new mongoose.Types.ObjectId().toString();
      const now = new Date();
      const doc = { _id: id, id, ...data, createdAt: now, updatedAt: now };
      orders.set(id, doc);
      return [doc];
    },
    async findById(id) {
      return orders.get(String(id)) ?? null;
    },
    find(filter = {}) {
      let matched = [...orders.values()].filter((d) => matchesFilter(d, filter));
      const chain = {
        sort() {
          matched = [...matched].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          return chain;
        },
        skip(n) {
          matched = matched.slice(n);
          return chain;
        },
        limit(n) {
          return Promise.resolve(matched.slice(0, n));
        },
      };
      return chain;
    },
    async countDocuments(filter = {}) {
      return [...orders.values()].filter((d) => matchesFilter(d, filter)).length;
    },
  };
}

function buildApp() {
  const owner1Id = new mongoose.Types.ObjectId().toString();
  const owner2Id = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();
  const customerId = new mongoose.Types.ObjectId().toString();
  const riderId = new mongoose.Types.ObjectId().toString();

  const rest1Id = new mongoose.Types.ObjectId().toString();
  const rest2Id = new mongoose.Types.ObjectId().toString();
  const rest3Id = new mongoose.Types.ObjectId().toString();
  const inactiveId = new mongoose.Types.ObjectId().toString();

  const RestaurantModel = createInMemoryRestaurantModel([
    {
      _id: rest1Id,
      ownerId: owner1Id,
      name: 'Deccan Spice House',
      isActive: true,
      location: { type: 'Point', coordinates: [78.3991, 17.4932] },
      menu: [
        { itemId: 'dsh_biryani', name: 'Hyderabadi Biryani', price: 299, isAvailable: true },
        { itemId: 'dsh_haleem', name: 'Shahi Haleem', price: 250, isAvailable: false },
      ],
      createdAt: new Date('2026-12-26T10:00:00Z'),
      updatedAt: new Date('2026-12-26T10:00:00Z'),
    },
    {
      _id: rest2Id,
      ownerId: owner2Id,
      name: 'Napoli Pizza Studio',
      isActive: true,
      location: { type: 'Point', coordinates: [78.4015, 17.4948] },
      menu: [{ itemId: 'nps_margherita', name: 'Margherita', price: 279, isAvailable: true }],
      createdAt: new Date('2026-12-26T11:00:00Z'),
      updatedAt: new Date('2026-12-26T11:00:00Z'),
    },
    {
      _id: rest3Id,
      ownerId: owner1Id,
      name: 'Udupi Spice Corner',
      isActive: true,
      location: { type: 'Point', coordinates: [78.3968, 17.4919] },
      menu: [{ itemId: 'usc_dosa', name: 'Masala Dosa', price: 110, isAvailable: true }],
      createdAt: new Date('2026-12-26T12:00:00Z'),
      updatedAt: new Date('2026-12-26T12:00:00Z'),
    },
    {
      _id: inactiveId,
      ownerId: owner2Id,
      name: 'Closed Spice Kitchen',
      isActive: false,
      location: { type: 'Point', coordinates: [78.4, 17.5] },
      menu: [{ itemId: 'csk_1', name: 'Closed Item', price: 100, isAvailable: true }],
      createdAt: new Date('2026-12-26T13:00:00Z'),
      updatedAt: new Date('2026-12-26T13:00:00Z'),
    },
  ]);

  const users = new Map([
    [
      owner1Id,
      { id: owner1Id, name: 'Owner One', email: 'owner1@test.com', role: ROLES.RESTAURANT },
    ],
    [
      owner2Id,
      { id: owner2Id, name: 'Owner Two', email: 'owner2@test.com', role: ROLES.RESTAURANT },
    ],
    [adminId, { id: adminId, name: 'Ops Admin', email: 'admin@test.com', role: ROLES.ADMIN }],
    [
      customerId,
      {
        id: customerId,
        name: 'Asha Rao',
        email: 'secret-customer-email@test.com',
        role: ROLES.CUSTOMER,
      },
    ],
    [riderId, { id: riderId, name: 'Fleet Rider', email: 'rider@test.com', role: ROLES.RIDER }],
  ]);

  const UserModel = {
    async findById(id) {
      return users.get(String(id)) ?? null;
    },
    find({ _id }) {
      const ids = (_id?.$in ?? []).map(String);
      const matched = ids.map((id) => users.get(id)).filter(Boolean);
      return {
        async select() {
          return matched.map((u) => ({ _id: u.id, id: u.id, name: u.name }));
        },
      };
    },
  };

  const OrderModel = createInMemoryOrderModel();
  const OrderEventModel = {
    async create() {
      return [];
    },
  };
  const idempotencyRecords = new Map();
  const IdempotencyModel = {
    async findOne({ customerId: cId, key }) {
      return idempotencyRecords.get(`${cId}:${key}`) ?? null;
    },
    async create([data]) {
      const doc = {
        ...data,
        async save() {
          idempotencyRecords.set(`${data.customerId}:${data.key}`, doc);
          return doc;
        },
      };
      idempotencyRecords.set(`${data.customerId}:${data.key}`, doc);
      return [doc];
    },
  };

  const restaurantSvc = createRestaurantService({ RestaurantModel, OrderModel, UserModel });
  const orderSvc = createOrderService({
    OrderModel,
    OrderEventModel,
    IdempotencyModel,
    RestaurantModel,
    runInTransaction: async (fn) => fn(null),
  });
  const authenticate = createAuthenticate({ UserModel });

  const app = createApp({
    restaurantRouterOptions: { service: restaurantSvc, authenticate },
    orderRouterOptions: { service: orderSvc, authenticate },
  });

  return {
    app,
    OrderModel,
    owner1Token: signAccessToken(users.get(owner1Id)),
    owner2Token: signAccessToken(users.get(owner2Id)),
    adminToken: signAccessToken(users.get(adminId)),
    customerToken: signAccessToken(users.get(customerId)),
    riderToken: signAccessToken(users.get(riderId)),
    customerId,
    rest1Id,
    rest2Id,
    rest3Id,
    inactiveId,
  };
}

describe('Restaurant catalog, menu, and incoming orders APIs', () => {
  beforeEach(setupEnv);
  afterEach(resetEnvCache);

  test('GET /api/restaurants lists only active restaurants with pagination metadata', async () => {
    const { app, rest3Id, rest2Id, rest1Id } = buildApp();

    const page1 = await request(app).get('/api/restaurants?page=1&limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
    expect(page1.body.restaurants.map((r) => r.id)).toEqual([rest3Id, rest2Id]);
    expect(page1.body.restaurants[0].ownerId).toBeUndefined();

    const page2 = await request(app).get('/api/restaurants?page=2&limit=2');
    expect(page2.status).toBe(200);
    expect(page2.body.restaurants.map((r) => r.id)).toEqual([rest1Id]);
  });

  test('GET /api/restaurants supports safe case-insensitive search and validates query params', async () => {
    const { app, rest1Id, rest3Id } = buildApp();

    const search = await request(app).get('/api/restaurants?search=spice');
    expect(search.status).toBe(200);
    expect(search.body.restaurants.map((r) => r.id)).toEqual([rest3Id, rest1Id]);

    const regexChars = await request(app).get('/api/restaurants?search=.*+?');
    expect(regexChars.status).toBe(200);
    expect(regexChars.body.restaurants).toEqual([]);

    const badQuery = await request(app).get('/api/restaurants?page=0&limit=100');
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.code).toBe('VALIDATION_ERROR');
  });

  test('GET /api/restaurants/:id/menu returns embedded menu items and hides ownerId', async () => {
    const { app, rest1Id, inactiveId } = buildApp();

    const full = await request(app).get(`/api/restaurants/${rest1Id}/menu`);
    expect(full.status).toBe(200);
    expect(full.body.menu).toHaveLength(2);

    const avail = await request(app).get(`/api/restaurants/${rest1Id}/menu?availableOnly=true`);
    expect(avail.status).toBe(200);
    expect(avail.body.menu).toEqual([
      { itemId: 'dsh_biryani', name: 'Hyderabadi Biryani', price: 299, isAvailable: true },
    ]);

    const inactive = await request(app).get(`/api/restaurants/${inactiveId}/menu`);
    expect(inactive.status).toBe(404);

    const badId = await request(app).get('/api/restaurants/not-an-object-id/menu');
    expect(badId.status).toBe(400);
  });

  test('GET /api/restaurants/mine returns only restaurants owned by caller (or all for ADMIN)', async () => {
    const { app, owner1Token, adminToken, customerToken, rest1Id, rest3Id } = buildApp();

    const mine = await request(app)
      .get('/api/restaurants/mine')
      .set('Authorization', `Bearer ${owner1Token}`);
    expect(mine.status).toBe(200);
    expect(mine.body.restaurants.map((r) => r.id).sort()).toEqual([rest1Id, rest3Id].sort());

    const adminMine = await request(app)
      .get('/api/restaurants/mine')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminMine.status).toBe(200);
    expect(adminMine.body.restaurants).toHaveLength(4);

    const custMine = await request(app)
      .get('/api/restaurants/mine')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(custMine.status).toBe(403);
  });

  describe('GET /api/restaurants/:id/orders', () => {
    test('rejects unauthenticated, CUSTOMER, RIDER, and other restaurant owners', async () => {
      const { app, rest1Id, customerToken, riderToken, owner2Token } = buildApp();

      const unauth = await request(app).get(`/api/restaurants/${rest1Id}/orders`);
      expect(unauth.status).toBe(401);

      const cust = await request(app)
        .get(`/api/restaurants/${rest1Id}/orders`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(cust.status).toBe(403);

      const rider = await request(app)
        .get(`/api/restaurants/${rest1Id}/orders`)
        .set('Authorization', `Bearer ${riderToken}`);
      expect(rider.status).toBe(403);

      const otherOwner = await request(app)
        .get(`/api/restaurants/${rest1Id}/orders`)
        .set('Authorization', `Bearer ${owner2Token}`);
      expect(otherOwner.status).toBe(403);
      expect(otherOwner.body.code).toBe('FORBIDDEN');
    });

    test('returns 400 on malformed restaurant ID and 404 on unknown restaurant', async () => {
      const { app, owner1Token } = buildApp();

      const bad = await request(app)
        .get('/api/restaurants/bad-id/orders')
        .set('Authorization', `Bearer ${owner1Token}`);
      expect(bad.status).toBe(400);
      expect(bad.body.code).toBe('VALIDATION_ERROR');

      const missing = await request(app)
        .get(`/api/restaurants/${new mongoose.Types.ObjectId().toString()}/orders`)
        .set('Authorization', `Bearer ${owner1Token}`);
      expect(missing.status).toBe(404);
      expect(missing.body.code).toBe('RESTAURANT_NOT_FOUND');
    });

    test('returns empty feed cleanly when restaurant has no orders', async () => {
      const { app, owner1Token, rest1Id } = buildApp();

      const res = await request(app)
        .get(`/api/restaurants/${rest1Id}/orders`)
        .set('Authorization', `Bearer ${owner1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.orders).toEqual([]);
      expect(res.body.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      });
      expect(res.body.counts.PLACED).toBe(0);
    });

    test('supports pagination, status filtering, newest-first sorting, privacy hygiene, and ADMIN access', async () => {
      const { app, OrderModel, owner1Token, adminToken, customerId, rest1Id, rest2Id } = buildApp();

      const idOld = new mongoose.Types.ObjectId().toString();
      const idMid = new mongoose.Types.ObjectId().toString();
      const idNew = new mongoose.Types.ObjectId().toString();
      const idOther = new mongoose.Types.ObjectId().toString();

      OrderModel._store.set(idOld, {
        _id: idOld,
        id: idOld,
        restaurantId: rest1Id,
        customerId,
        status: 'PLACED',
        paymentStatus: 'PENDING',
        total: 299,
        items: [
          {
            itemId: 'dsh_biryani',
            name: 'Hyderabadi Biryani',
            price: 299,
            quantity: 1,
            subtotal: 299,
          },
        ],
        deliveryLocation: { lat: 17.495, lng: 78.401 },
        createdAt: new Date('2026-12-26T10:00:00Z'),
        updatedAt: new Date('2026-12-26T10:00:00Z'),
      });
      OrderModel._store.set(idMid, {
        _id: idMid,
        id: idMid,
        restaurantId: rest1Id,
        customerId,
        status: 'ACCEPTED',
        paymentStatus: 'PAID',
        total: 598,
        items: [
          {
            itemId: 'dsh_biryani',
            name: 'Hyderabadi Biryani',
            price: 299,
            quantity: 2,
            subtotal: 598,
          },
        ],
        deliveryLocation: { lat: 17.495, lng: 78.401 },
        createdAt: new Date('2026-12-26T11:00:00Z'),
        updatedAt: new Date('2026-12-26T11:05:00Z'),
      });
      OrderModel._store.set(idNew, {
        _id: idNew,
        id: idNew,
        restaurantId: rest1Id,
        customerId,
        status: 'PLACED',
        paymentStatus: 'PAID',
        total: 299,
        items: [
          {
            itemId: 'dsh_biryani',
            name: 'Hyderabadi Biryani',
            price: 299,
            quantity: 1,
            subtotal: 299,
          },
        ],
        deliveryLocation: { lat: 17.495, lng: 78.401 },
        createdAt: new Date('2026-12-26T12:00:00Z'),
        updatedAt: new Date('2026-12-26T12:00:00Z'),
      });
      OrderModel._store.set(idOther, {
        _id: idOther,
        id: idOther,
        restaurantId: rest2Id,
        customerId,
        status: 'PLACED',
        paymentStatus: 'PAID',
        total: 279,
        items: [
          { itemId: 'nps_margherita', name: 'Margherita', price: 279, quantity: 1, subtotal: 279 },
        ],
        deliveryLocation: { lat: 17.495, lng: 78.401 },
        createdAt: new Date('2026-12-26T13:00:00Z'),
        updatedAt: new Date('2026-12-26T13:00:00Z'),
      });

      const page1 = await request(app)
        .get(`/api/restaurants/${rest1Id}/orders?page=1&limit=2`)
        .set('Authorization', `Bearer ${owner1Token}`);
      expect(page1.status).toBe(200);
      expect(page1.body.orders.map((o) => o.id)).toEqual([idNew, idMid]); // newest first, excludes rest2Id
      expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
      expect(page1.body.counts.PLACED).toBe(2);
      expect(page1.body.counts.ACCEPTED).toBe(1);
      // Privacy check: expose customer name only, never email!
      expect(page1.body.orders[0].customer).toEqual({ id: customerId, name: 'Asha Rao' });
      expect(page1.body.orders[0].customer.email).toBeUndefined();

      const filtered = await request(app)
        .get(`/api/restaurants/${rest1Id}/orders?status=ACCEPTED`)
        .set('Authorization', `Bearer ${owner1Token}`);
      expect(filtered.status).toBe(200);
      expect(filtered.body.orders.map((o) => o.id)).toEqual([idMid]);

      const adminView = await request(app)
        .get(`/api/restaurants/${rest1Id}/orders`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminView.status).toBe(200);
      expect(adminView.body.orders).toHaveLength(3);
    });

    test('customer checkout order appears immediately in owning restaurant feed only', async () => {
      const { app, customerToken, owner1Token, owner2Token, rest1Id, rest2Id } = buildApp();

      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', 'feed-visibility-001')
        .send({
          restaurantId: rest1Id,
          items: [{ itemId: 'dsh_biryani', quantity: 2 }],
          deliveryLocation: { lat: 17.495, lng: 78.401, address: 'Hitech City' },
          total: 1,
        });
      expect(orderRes.status).toBe(201);
      expect(orderRes.body.total).toBe(598);

      const owner1Feed = await request(app)
        .get(`/api/restaurants/${rest1Id}/orders`)
        .set('Authorization', `Bearer ${owner1Token}`);
      expect(owner1Feed.status).toBe(200);
      expect(owner1Feed.body.orders.map((o) => o.id)).toContain(orderRes.body.id);

      const owner2Feed = await request(app)
        .get(`/api/restaurants/${rest2Id}/orders`)
        .set('Authorization', `Bearer ${owner2Token}`);
      expect(owner2Feed.status).toBe(200);
      expect(owner2Feed.body.orders).toEqual([]);
    });
  });
});
