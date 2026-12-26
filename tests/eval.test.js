import jwt from 'jsonwebtoken';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { createAuthenticate } from '../src/middleware/auth.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../src/modules/orders/order.constants.js';
import { createOrderService } from '../src/modules/orders/order.service.js';
import { createPaymentService } from '../src/modules/payments/payment.service.js';
import { buildSignatureHeader } from '../src/modules/payments/webhookSignature.js';
import { createDispatchService } from '../src/modules/dispatch/dispatch.service.js';
import {
  UPDATE_LOCATION_IF_NEWER_LUA,
  createRiderLocationService,
} from '../src/modules/riders/riderLocation.service.js';
import { createEvalService } from '../src/modules/eval/eval.service.js';

const TEST_JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';
const TEST_WEBHOOK_SECRET = 'whsec_aiopen_r2_test';

function setupTestEnv(evalEnabled = 'true') {
  process.env.PORT = '5000';
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = 'mongodb://localhost:27017/tomato-live-test';
  process.env.REDIS_URL = 'redis://localhost:6379';
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  process.env.ENABLE_EVAL_ENDPOINT = evalEnabled;
  resetEnvCache();
}

function createEvalAndE2EHarness({ evalEnabled = true } = {}) {
  const users = new Map();
  const restaurants = new Map();
  const riderProfiles = new Map();
  const orders = new Map();
  const orderEvents = [];
  const idempotencyRecords = new Map();
  const payments = new Map();
  const webhookEvents = new Map();
  const offers = new Map();
  const riderLocations = new Map();
  const redisStrings = new Map();

  const redis = {
    async geoadd(_key, lng, lat, member) {
      riderLocations.set(member, [String(lng), String(lat)]);
      return 1;
    },
    async geopos(_key, member) {
      return [riderLocations.get(member) ?? null];
    },
    async geosearch(_key, _f, _lng, _lat, _b, _r, _u, _a, _c, count) {
      return [...riderLocations.entries()]
        .slice(0, Number(count))
        .map(([id, coords]) => [id, '0.2000', coords]);
    },
    async zadd() {
      return 1;
    },
    async zscore() {
      return String(Date.now());
    },
    async zmscore(_key, ...members) {
      return members.map(() => String(Date.now()));
    },
    async hset() {
      return 1;
    },
    async hget() {
      return 'ONLINE';
    },
    async hmget(_key, ...fields) {
      return fields.map(() => 'ONLINE');
    },
    async hgetall() {
      return {};
    },
    async del() {
      return 1;
    },
    async expire() {
      return 1;
    },
    async get(key) {
      return redisStrings.get(key) ?? null;
    },
    async set(key, value, m1, _ttl, m2) {
      if (m1 === 'PX' && m2 === 'NX' && redisStrings.has(key)) return null;
      redisStrings.set(key, value);
      return 'OK';
    },
    async eval(script, _n, ...args) {
      if (script === UPDATE_LOCATION_IF_NEWER_LUA) {
        const [
          locationsKey,
          lastSeenKey,
          statusKey,
          metaKey,
          lngStr,
          latStr,
          nowStr,
          riderId,
          onlineStatus,
          metaJson,
        ] = args;
        await redis.geoadd(locationsKey, lngStr, latStr, riderId);
        await redis.zadd(lastSeenKey, nowStr, riderId);
        await redis.hset(statusKey, riderId, onlineStatus);
        redisStrings.set(metaKey, metaJson);
        return 1;
      }
      const [key, token] = args;
      if (redisStrings.get(key) === token) {
        redisStrings.delete(key);
        return 1;
      }
      return 0;
    },
    async publish() {
      return 1;
    },
    pipeline() {
      const ops = [];
      const pipe = {
        geoadd: (...a) => (ops.push(() => redis.geoadd(...a)), pipe),
        geopos: (...a) => (ops.push(() => redis.geopos(...a)), pipe),
        zadd: (...a) => (ops.push(() => redis.zadd(...a)), pipe),
        zscore: (...a) => (ops.push(() => redis.zscore(...a)), pipe),
        zmscore: (...a) => (ops.push(() => redis.zmscore(...a)), pipe),
        hset: (...a) => (ops.push(() => redis.hset(...a)), pipe),
        hget: (...a) => (ops.push(() => redis.hget(...a)), pipe),
        hmget: (...a) => (ops.push(() => redis.hmget(...a)), pipe),
        hgetall: (...a) => (ops.push(() => redis.hgetall(...a)), pipe),
        get: (...a) => (ops.push(() => redis.get(...a)), pipe),
        del: (...a) => (ops.push(() => redis.del(...a)), pipe),
        expire: (...a) => (ops.push(() => redis.expire(...a)), pipe),
        async exec() {
          const out = [];
          for (const op of ops) out.push([null, await op()]);
          return out;
        },
      };
      return pipe;
    },
  };

  const UserModel = {
    async insertMany(docs) {
      return docs.map((d) => {
        const id = new mongoose.Types.ObjectId().toString();
        const doc = { ...d, id, _id: id };
        users.set(id, doc);
        return doc;
      });
    },
    async findById(id) {
      return users.get(String(id)) ?? null;
    },
  };

  const RestaurantModel = {
    async insertMany(docs) {
      return docs.map((d) => {
        const id = new mongoose.Types.ObjectId().toString();
        const doc = { ...d, id, _id: id };
        restaurants.set(id, doc);
        return doc;
      });
    },
    async findById(id) {
      return restaurants.get(String(id)) ?? null;
    },
  };

  const RiderProfileModel = {
    async insertMany(docs) {
      return docs.map((d) => {
        const doc = { ...d };
        riderProfiles.set(String(d.userId), doc);
        return doc;
      });
    },
    async find(filter) {
      return [...riderProfiles.values()].filter((p) =>
        filter.userId.$in.map(String).includes(String(p.userId))
      );
    },
    async findOneAndUpdate(filter, update) {
      const p = riderProfiles.get(String(filter.userId));
      if (!p) return null;
      if (filter.$expr && !(p.activeOrders < p.capacity)) return null;
      if (filter.activeOrders?.$gt !== undefined && !(p.activeOrders > filter.activeOrders.$gt)) {
        return null;
      }
      const updated = { ...p, activeOrders: p.activeOrders + (update.$inc?.activeOrders ?? 0) };
      riderProfiles.set(String(filter.userId), updated);
      return updated;
    },
  };

  const OrderModel = {
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const id = new mongoose.Types.ObjectId().toString();
      const doc = { ...input, id, _id: id, createdAt: new Date(), updatedAt: new Date() };
      orders.set(id, doc);
      return [doc];
    },
    async findById(id) {
      return orders.get(String(id)) ?? null;
    },
    async findOneAndUpdate(filter, update) {
      const doc = orders.get(String(filter._id));
      if (!doc) return null;
      if (filter.status && doc.status !== filter.status) return null;
      if (filter.riderId === null && doc.riderId !== null) return null;
      if (filter.paymentStatus?.$ne && doc.paymentStatus === filter.paymentStatus.$ne) return null;
      const updated = { ...doc, ...(update.$set ?? {}), updatedAt: new Date() };
      orders.set(doc.id, updated);
      return updated;
    },
  };

  const OrderEventModel = {
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      orderEvents.push(input);
      return [input];
    },
  };

  const IdempotencyModel = {
    async findOne({ customerId, key }) {
      return idempotencyRecords.get(`${customerId}:${key}`) ?? null;
    },
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const record = {
        ...input,
        async save() {
          idempotencyRecords.set(`${this.customerId}:${this.key}`, this);
        },
      };
      idempotencyRecords.set(`${input.customerId}:${input.key}`, record);
      return [record];
    },
  };

  const PaymentModel = {
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      payments.set(input.providerEventId, input);
      return [input];
    },
  };

  const WebhookEventModel = {
    async findOne({ providerEventId }) {
      return webhookEvents.get(providerEventId) ?? null;
    },
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const record = {
        ...input,
        async save() {
          webhookEvents.set(this.providerEventId, this);
        },
      };
      webhookEvents.set(input.providerEventId, record);
      return [record];
    },
  };

  const DispatchOfferModel = {
    async findById(id) {
      return offers.get(String(id)) ?? null;
    },
    async findOne(filter) {
      return (
        [...offers.values()].find(
          (o) => String(o.orderId) === String(filter.orderId) && o.status === filter.status
        ) ?? null
      );
    },
    async find(filter) {
      return [...offers.values()].filter((o) => {
        if (filter.orderId && String(o.orderId) !== String(filter.orderId)) return false;
        if (filter.riderId && String(o.riderId) !== String(filter.riderId)) return false;
        if (filter.status && o.status !== filter.status) return false;
        return true;
      });
    },
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const id = new mongoose.Types.ObjectId().toString();
      const doc = { ...input, id, _id: id };
      offers.set(id, doc);
      return [doc];
    },
    async findOneAndUpdate(filter, update) {
      const doc = offers.get(String(filter._id));
      if (!doc || (filter.status && doc.status !== filter.status)) return null;
      const updated = { ...doc, ...(update.$set ?? {}) };
      offers.set(doc.id, updated);
      return updated;
    },
    async updateMany() {
      return { modifiedCount: 0 };
    },
  };

  const runInTransaction = async (fn) => fn(null);
  const enqueuedJobs = [];

  const locationService = createRiderLocationService({ getClient: () => redis });
  const evalService = createEvalService({
    UserModel,
    RestaurantModel,
    RiderProfileModel,
    locationService,
  });
  const orderService = createOrderService({
    OrderModel,
    OrderEventModel,
    RestaurantModel,
    IdempotencyModel,
    RiderProfileModel,
    DispatchOfferModel,
    dispatchPublisher: async (job) => enqueuedJobs.push(job),
    statusPublisher: null,
    runInTransaction,
  });
  const paymentService = createPaymentService({
    OrderModel,
    OrderEventModel,
    PaymentModel,
    WebhookEventModel,
    runInTransaction,
  });
  const dispatchService = createDispatchService({
    OrderModel,
    OrderEventModel,
    RestaurantModel,
    RiderProfileModel,
    DispatchOfferModel,
    locationService,
    enqueueDispatch: async (job) => enqueuedJobs.push(job),
    enqueueExpiry: async () => {},
    riderAssignedPublisher: null,
    getRedis: () => redis,
    runInTransaction,
    notifyRider: async () => {},
  });

  const authenticate = createAuthenticate({ UserModel });
  const app = createApp({
    evalRouterOptions: { service: evalService, isEnabled: () => evalEnabled },
    orderRouterOptions: { service: orderService, authenticate },
    paymentRouterOptions: { service: paymentService },
    riderRouterOptions: { locationService, dispatchService, authenticate, onLocationUpdated: null },
  });

  return { app, riderLocations, riderProfiles, enqueuedJobs, dispatchService };
}

describe('Phase 9 – Evaluation Endpoint & End-to-End Integration', () => {
  afterEach(() => {
    resetEnvCache();
  });

  test('returns 404 when ENABLE_EVAL_ENDPOINT is false', async () => {
    setupTestEnv('false');
    const { app } = createEvalAndE2EHarness({ evalEnabled: false });

    const res = await request(app)
      .post('/api/eval/actors')
      .send({
        riders: 2,
        restaurants: 1,
        customers: 2,
        near: { lat: 17.493, lng: 78.399 },
        rider_capacity: 2,
      });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ROUTE_NOT_FOUND');
  });

  test('returns exact actor response structure with valid role JWTs and seeded GEO locations', async () => {
    setupTestEnv('true');
    const { app, riderLocations, riderProfiles } = createEvalAndE2EHarness({ evalEnabled: true });

    const res = await request(app)
      .post('/api/eval/actors')
      .send({
        riders: 10,
        restaurants: 5,
        customers: 10,
        near: { lat: 17.493, lng: 78.399 },
        rider_capacity: 2,
      });

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['customers', 'restaurants', 'riders']);
    expect(res.body.riders).toHaveLength(10);
    expect(res.body.restaurants).toHaveLength(5);
    expect(res.body.customers).toHaveLength(10);

    for (const rider of res.body.riders) {
      expect(Object.keys(rider).sort()).toEqual(['capacity', 'id', 'token']);
      expect(rider.capacity).toBe(2);
      expect(jwt.verify(rider.token, TEST_JWT_SECRET).role).toBe(ROLES.RIDER);
      expect(riderLocations.has(rider.id)).toBe(true);
      expect(riderProfiles.get(rider.id).capacity).toBe(2);
    }

    for (const rest of res.body.restaurants) {
      expect(Object.keys(rest).sort()).toEqual(['id', 'token']);
      expect(jwt.verify(rest.token, TEST_JWT_SECRET).role).toBe(ROLES.RESTAURANT);
    }

    for (const cust of res.body.customers) {
      expect(Object.keys(cust).sort()).toEqual(['id', 'token']);
      expect(jwt.verify(cust.token, TEST_JWT_SECRET).role).toBe(ROLES.CUSTOMER);
    }
  });

  test('rejects invalid /api/eval/actors request body with 400', async () => {
    setupTestEnv('true');
    const { app } = createEvalAndE2EHarness({ evalEnabled: true });

    const res = await request(app).post('/api/eval/actors').send({ riders: -1 });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  test('full E2E flow: eval actors -> order -> signed payment webhook -> READY -> dispatch -> accept -> deliver -> capacity released', async () => {
    setupTestEnv('true');
    const { app, riderProfiles, enqueuedJobs, dispatchService } = createEvalAndE2EHarness({
      evalEnabled: true,
    });

    const actors = await request(app)
      .post('/api/eval/actors')
      .send({
        riders: 3,
        restaurants: 1,
        customers: 1,
        near: { lat: 17.493, lng: 78.399 },
        rider_capacity: 2,
      });

    const customer = actors.body.customers[0];
    const restaurant = actors.body.restaurants[0];

    // 1. Place order
    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer.token}`)
      .set('Idempotency-Key', 'e2e-order-1')
      .send({
        restaurantId: restaurant.id,
        items: [{ itemId: 'item_1', quantity: 2 }],
        deliveryLocation: { lat: 17.505, lng: 78.41 },
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.total).toBe(500);
    const orderId = orderRes.body.id;

    // 2. Signed payment webhook
    const rawBody = JSON.stringify({
      id: 'evt_e2e_1',
      type: 'payment.succeeded',
      data: { order_id: orderId, amount: 500 },
    });
    const sig = buildSignatureHeader({
      secret: TEST_WEBHOOK_SECRET,
      timestamp: Math.floor(Date.now() / 1000),
      rawBody,
    });
    const payRes = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Signature', sig)
      .send(rawBody);
    expect(payRes.status).toBe(200);
    expect(payRes.body.paymentStatus).toBe(PAYMENT_STATUS.PAID);

    // 3. Restaurant ACCEPTED -> READY (enqueues dispatch job)
    const accRes = await request(app)
      .post(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ status: ORDER_STATUS.ACCEPTED });
    expect(accRes.status).toBe(200);

    const readyRes = await request(app)
      .post(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ status: ORDER_STATUS.READY });
    expect(readyRes.status).toBe(200);
    expect(enqueuedJobs).toHaveLength(1);

    // 4. Async dispatch worker runs
    const dispatched = await dispatchService.dispatchOrder({ orderId });
    expect(dispatched.status).toBe('offered');
    const chosenRider = actors.body.riders.find((r) => r.id === dispatched.riderId);

    // 5. Rider checks offers contract and accepts
    const offersRes = await request(app)
      .get(`/api/riders/${chosenRider.id}/offers`)
      .set('Authorization', `Bearer ${chosenRider.token}`);
    expect(offersRes.status).toBe(200);
    expect(offersRes.body).toEqual({
      offers: [{ offer_id: dispatched.offerId, order_id: orderId }],
    });

    const acceptRes = await request(app)
      .post(`/api/riders/${chosenRider.id}/offers/${dispatched.offerId}/accept`)
      .set('Authorization', `Bearer ${chosenRider.token}`);
    expect(acceptRes.status).toBe(200);
    expect(riderProfiles.get(chosenRider.id).activeOrders).toBe(1);

    // 6. Rider picks up and delivers -> capacity released back to 0
    const pickupRes = await request(app)
      .post(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${chosenRider.token}`)
      .send({ status: ORDER_STATUS.PICKED_UP });
    expect(pickupRes.status).toBe(200);

    const deliverRes = await request(app)
      .post(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${chosenRider.token}`)
      .send({ status: ORDER_STATUS.DELIVERED });
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.status).toBe(ORDER_STATUS.DELIVERED);
    expect(riderProfiles.get(chosenRider.id).activeOrders).toBe(0);
  });
});
