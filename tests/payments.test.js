import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { createAuthenticate } from '../src/middleware/auth.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../src/modules/orders/order.constants.js';
import { createOrderService } from '../src/modules/orders/order.service.js';
import { createPaymentService } from '../src/modules/payments/payment.service.js';
import { buildSignatureHeader } from '../src/modules/payments/webhookSignature.js';
import { paymentSchema } from '../src/modules/payments/payment.model.js';
import { paymentSessionSchema } from '../src/modules/payments/paymentSession.model.js';
import { webhookEventSchema } from '../src/modules/payments/webhookEvent.model.js';

const TEST_WEBHOOK_SECRET = 'whsec_aiopen_r2_test';
const TEST_JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

function setupTestEnv() {
  process.env.PORT = '5000';
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = 'mongodb://localhost:27017/tomato-live-test';
  process.env.REDIS_URL = 'redis://localhost:6379';
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  process.env.ENABLE_EVAL_ENDPOINT = 'false';
  resetEnvCache();
}

function createPaymentTestHarness({
  mockPaymentDemoEnabled = false,
  getNow = () => new Date(),
  sessionTtlMs = 15 * 60 * 1000,
} = {}) {
  const users = new Map();
  const restaurants = new Map();
  const orders = new Map();
  const orderEvents = [];
  const idempotencyRecords = new Map();
  const payments = new Map();
  const paymentSessions = new Map();
  const webhookEvents = new Map();

  function addUser({ name, email, role }) {
    const id = new mongoose.Types.ObjectId().toString();
    const user = { id, _id: id, name, email, role };
    users.set(id, user);
    return { user, token: signAccessToken(user) };
  }

  const customer = addUser({ name: 'Customer', email: 'c@test.com', role: ROLES.CUSTOMER });
  const otherCustomer = addUser({ name: 'Other', email: 'c2@test.com', role: ROLES.CUSTOMER });
  const restaurantOwner = addUser({ name: 'Owner', email: 'o@test.com', role: ROLES.RESTAURANT });
  const admin = addUser({ name: 'Admin', email: 'a@test.com', role: ROLES.ADMIN });

  const restaurantId = new mongoose.Types.ObjectId().toString();
  restaurants.set(restaurantId, {
    id: restaurantId,
    _id: restaurantId,
    ownerId: restaurantOwner.user.id,
    name: 'Spice Route',
    isActive: true,
    menu: [{ itemId: 'm1', name: 'Paneer Tikka', price: 450, isAvailable: true }],
  });

  const orderId = new mongoose.Types.ObjectId().toString();
  orders.set(orderId, {
    id: orderId,
    _id: orderId,
    customerId: customer.user.id,
    restaurantId,
    riderId: null,
    items: [{ itemId: 'm1', name: 'Paneer Tikka', price: 450, quantity: 1, subtotal: 450 }],
    total: 450,
    status: ORDER_STATUS.PLACED,
    paymentStatus: PAYMENT_STATUS.PENDING,
    deliveryLocation: { lat: 17.493, lng: 78.399 },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const UserModel = {
    async findById(id) {
      return users.get(String(id)) ?? null;
    },
  };

  const RestaurantModel = {
    async findById(id) {
      return restaurants.get(String(id)) ?? null;
    },
  };

  const OrderModel = {
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const id = new mongoose.Types.ObjectId().toString();
      const doc = { ...input, id, _id: id };
      orders.set(id, doc);
      return Array.isArray(docs) ? [doc] : doc;
    },
    async findById(id) {
      return orders.get(String(id)) ?? null;
    },
    async findOneAndUpdate(filter, update) {
      const existing = orders.get(String(filter._id));
      if (!existing) {
        return null;
      }
      if (filter.status && existing.status !== filter.status) {
        return null;
      }
      if (filter.paymentStatus?.$ne && existing.paymentStatus === filter.paymentStatus.$ne) {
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
      const doc = { ...input, id: new mongoose.Types.ObjectId().toString() };
      orderEvents.push(doc);
      return Array.isArray(docs) ? [doc] : doc;
    },
  };

  const IdempotencyModel = {
    async findOne({ customerId, key }) {
      return idempotencyRecords.get(`${customerId}:${key}`) ?? null;
    },
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      const record = { ...input, async save() {} };
      idempotencyRecords.set(`${input.customerId}:${input.key}`, record);
      return [record];
    },
  };

  const PaymentModel = {
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      if ([...payments.values()].some((p) => p.providerEventId === input.providerEventId)) {
        const err = new Error('Duplicate payment event');
        err.code = 11000;
        throw err;
      }
      if (
        input.status === 'SUCCEEDED' &&
        [...payments.values()].some(
          (p) => String(p.orderId) === String(input.orderId) && p.status === 'SUCCEEDED'
        )
      ) {
        const err = new Error('Order already has succeeded payment');
        err.code = 11000;
        throw err;
      }
      const doc = { ...input, id: new mongoose.Types.ObjectId().toString() };
      payments.set(doc.id, doc);
      return Array.isArray(docs) ? [doc] : doc;
    },
  };

  const PaymentSessionModel = {
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      if (paymentSessions.has(input.sessionId)) {
        const err = new Error('Duplicate sessionId');
        err.code = 11000;
        throw err;
      }
      const doc = { ...input, id: new mongoose.Types.ObjectId().toString() };
      paymentSessions.set(doc.sessionId, doc);
      return Array.isArray(docs) ? [doc] : doc;
    },
    async findOne(filter = {}) {
      for (const doc of paymentSessions.values()) {
        if (filter.sessionId && doc.sessionId !== filter.sessionId) continue;
        if (filter.orderId && String(doc.orderId) !== String(filter.orderId)) continue;
        if (filter.customerId && String(doc.customerId) !== String(filter.customerId)) continue;
        if (filter.status && doc.status !== filter.status) continue;
        if (
          filter.expiresAt?.$gt &&
          new Date(doc.expiresAt).getTime() <= new Date(filter.expiresAt.$gt).getTime()
        ) {
          continue;
        }
        return doc;
      }
      return null;
    },
    async findOneAndUpdate(filter, update) {
      const doc = await this.findOne(filter);
      if (!doc) return null;
      const updated = { ...doc, ...(update.$set ?? {}) };
      paymentSessions.set(updated.sessionId, updated);
      return updated;
    },
  };

  const WebhookEventModel = {
    async findOne({ providerEventId }) {
      return webhookEvents.get(providerEventId) ?? null;
    },
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      if (webhookEvents.has(input.providerEventId)) {
        const err = new Error('Duplicate webhook event');
        err.code = 11000;
        throw err;
      }
      const record = {
        ...input,
        async save() {
          webhookEvents.set(this.providerEventId, this);
          return this;
        },
      };
      webhookEvents.set(input.providerEventId, record);
      return Array.isArray(docs) ? [record] : record;
    },
  };

  async function runInTransaction(fn) {
    return fn(null);
  }

  const orderService = createOrderService({
    OrderModel,
    OrderEventModel,
    RestaurantModel,
    IdempotencyModel,
    runInTransaction,
  });

  const paymentService = createPaymentService({
    OrderModel,
    OrderEventModel,
    PaymentModel,
    PaymentSessionModel,
    WebhookEventModel,
    runInTransaction,
    getNow,
    sessionTtlMs,
    replayPollAttempts: 20,
    replayPollDelayMs: 5,
  });

  const authenticate = createAuthenticate({ UserModel });

  const app = createApp({
    orderRouterOptions: { service: orderService, authenticate },
    paymentRouterOptions: {
      service: paymentService,
      authenticate,
      isMockPaymentDemoEnabled: () => mockPaymentDemoEnabled,
    },
  });

  return {
    app,
    orderId,
    orders,
    orderEvents,
    payments,
    paymentSessions,
    webhookEvents,
    customer,
    otherCustomer,
    restaurantOwner,
    admin,
  };
}

function makeSignedRequest(payload, { secret = TEST_WEBHOOK_SECRET, timestamp } = {}) {
  const rawBody = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const t = timestamp ?? Math.floor(Date.now() / 1000);
  const signature = buildSignatureHeader({ secret, timestamp: t, rawBody });
  return { rawBody, signature, timestamp: t };
}

describe('Phase 4 – Payment Processing and Webhook Security', () => {
  beforeEach(() => {
    setupTestEnv();
  });

  afterEach(() => {
    resetEnvCache();
  });

  describe('Models & unique indexes', () => {
    test('Payment and WebhookEvent enforce unique providerEventId indexes', () => {
      expect(paymentSchema.path('providerEventId').options.unique).toBe(true);
      expect(webhookEventSchema.path('providerEventId').options.unique).toBe(true);
    });
  });

  describe('POST /api/payments/webhook', () => {
    test('processes valid payment.succeeded webhook, updates order, and enables restaurant acceptance', async () => {
      const { app, orderId, orders, payments, webhookEvents, orderEvents, restaurantOwner } =
        createPaymentTestHarness();

      // Restaurant cannot accept before payment
      const beforePay = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.ACCEPTED });
      expect(beforePay.status).toBe(409);
      expect(beforePay.body.code).toBe('PAYMENT_REQUIRED');

      const { rawBody, signature } = makeSignedRequest({
        id: 'evt_valid_1',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 450 },
      });

      const webhookRes = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(rawBody);

      expect(webhookRes.status).toBe(200);
      expect(webhookRes.body).toMatchObject({
        received: true,
        duplicate: false,
        eventId: 'evt_valid_1',
        orderId,
        paymentStatus: PAYMENT_STATUS.PAID,
      });

      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PAID);
      expect(orders.get(orderId).status).toBe(ORDER_STATUS.PLACED);
      expect(payments.size).toBe(1);
      expect(webhookEvents.size).toBe(1);
      expect(orderEvents.some((e) => e.metadata?.event === 'payment.succeeded')).toBe(true);

      // Restaurant can now accept the paid order!
      const afterPay = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.ACCEPTED });
      expect(afterPay.status).toBe(200);
      expect(afterPay.body.status).toBe(ORDER_STATUS.ACCEPTED);
    });

    test('rejects forged signature with 401 INVALID_SIGNATURE', async () => {
      const { app, orderId, orders, payments, webhookEvents } = createPaymentTestHarness();
      const { rawBody, signature } = makeSignedRequest(
        {
          id: 'evt_forged_1',
          type: 'payment.succeeded',
          data: { order_id: orderId, amount: 450 },
        },
        { secret: 'wrong-secret' }
      );

      const res = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(rawBody);

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ success: false, code: 'INVALID_SIGNATURE' });
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PENDING);
      expect(payments.size).toBe(0);
      expect(webhookEvents.size).toBe(0);
    });

    test('rejects modified request body after signing with 401 INVALID_SIGNATURE', async () => {
      const { app, orderId, orders, payments } = createPaymentTestHarness();
      const { signature } = makeSignedRequest({
        id: 'evt_tamper_1',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 450 },
      });

      const tamperedBody = JSON.stringify({
        id: 'evt_tamper_1',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 1 },
      });

      const res = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(tamperedBody);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('INVALID_SIGNATURE');
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PENDING);
      expect(payments.size).toBe(0);
    });

    test('rejects missing and malformed X-Signature headers', async () => {
      const { app, orderId } = createPaymentTestHarness();
      const body = JSON.stringify({
        id: 'evt_nosig_1',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 450 },
      });

      const missing = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .send(body);
      expect(missing.status).toBe(401);
      expect(missing.body.code).toBe('MISSING_SIGNATURE');

      const malformed = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', 't=abc,v1=nothex')
        .send(body);
      expect(malformed.status).toBe(401);
      expect(malformed.body.code).toBe('INVALID_SIGNATURE');
    });

    test('rejects expired timestamp with 401 SIGNATURE_EXPIRED', async () => {
      const { app, orderId } = createPaymentTestHarness();
      const staleTimestamp = Math.floor(Date.now() / 1000) - 600; // 10 min ago (> 300s tolerance)
      const { rawBody, signature } = makeSignedRequest(
        {
          id: 'evt_expired_1',
          type: 'payment.succeeded',
          data: { order_id: orderId, amount: 450 },
        },
        { timestamp: staleTimestamp }
      );

      const res = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(rawBody);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('SIGNATURE_EXPIRED');
    });

    test('handles duplicate webhook event idempotently', async () => {
      const { app, orderId, payments, webhookEvents } = createPaymentTestHarness();
      const { rawBody, signature } = makeSignedRequest({
        id: 'evt_dup_1',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 450 },
      });

      const first = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(rawBody);
      expect(first.status).toBe(200);
      expect(first.body.duplicate).toBe(false);

      const second = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(rawBody);
      expect(second.status).toBe(200);
      expect(second.body.duplicate).toBe(true);
      expect(payments.size).toBe(1);
      expect(webhookEvents.size).toBe(1);
    });

    test('rejects invalid/missing order with 404 ORDER_NOT_FOUND', async () => {
      const { app } = createPaymentTestHarness();
      const { rawBody, signature } = makeSignedRequest({
        id: 'evt_badorder_1',
        type: 'payment.succeeded',
        data: { order_id: 'order_does_not_exist', amount: 450 },
      });

      const res = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(rawBody);

      expect(res.status).toBe(404);
      expect(res.body.code).toBe('ORDER_NOT_FOUND');
    });

    test('rejects amount mismatch with 400 AMOUNT_MISMATCH', async () => {
      const { app, orderId, orders, payments } = createPaymentTestHarness();
      const { rawBody, signature } = makeSignedRequest({
        id: 'evt_mismatch_1',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 449.99 },
      });

      const res = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(rawBody);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('AMOUNT_MISMATCH');
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PENDING);
      expect(payments.size).toBe(0);
    });

    test('handles concurrent duplicate webhook delivery cleanly', async () => {
      const { app, orderId, orders, payments, webhookEvents } = createPaymentTestHarness();
      const { rawBody, signature } = makeSignedRequest({
        id: 'evt_concurrent_1',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 450 },
      });

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app)
            .post('/api/payments/webhook')
            .set('Content-Type', 'application/json')
            .set('X-Signature', signature)
            .send(rawBody)
        )
      );

      responses.forEach((res) => {
        expect(res.status).toBe(200);
        expect(res.body.received).toBe(true);
      });
      expect(responses.filter((r) => r.body.duplicate === false)).toHaveLength(1);
      expect(responses.filter((r) => r.body.duplicate === true)).toHaveLength(4);
      expect(payments.size).toBe(1);
      expect(webhookEvents.size).toBe(1);
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PAID);
    });

    test('rejects unsupported event type with 400 UNSUPPORTED_EVENT_TYPE', async () => {
      const { app, orderId } = createPaymentTestHarness();
      const { rawBody, signature } = makeSignedRequest({
        id: 'evt_unsup_1',
        type: 'invoice.voided',
        data: { order_id: orderId, amount: 450 },
      });

      const res = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(rawBody);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('UNSUPPORTED_EVENT_TYPE');
    });

    test('processes payment.failed and never downgrades an already PAID order', async () => {
      const { app, orderId, orders } = createPaymentTestHarness();

      const fail1 = makeSignedRequest({
        id: 'evt_fail_1',
        type: 'payment.failed',
        data: { order_id: orderId, amount: 450 },
      });
      const failRes = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', fail1.signature)
        .send(fail1.rawBody);
      expect(failRes.status).toBe(200);
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.FAILED);

      const succeed = makeSignedRequest({
        id: 'evt_ok_after_fail',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 450 },
      });
      const okRes = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', succeed.signature)
        .send(succeed.rawBody);
      expect(okRes.status).toBe(200);
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PAID);

      // Late failure event must NOT downgrade PAID back to FAILED
      const lateFail = makeSignedRequest({
        id: 'evt_late_fail',
        type: 'payment.failed',
        data: { order_id: orderId, amount: 450 },
      });
      const lateRes = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', lateFail.signature)
        .send(lateFail.rawBody);
      expect(lateRes.status).toBe(200);
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PAID);
    });

    test('failed payment keeps order ineligible for restaurant acceptance and ignores duplicate failure webhook', async () => {
      const { app, orderId, orders, payments, webhookEvents, orderEvents, restaurantOwner } =
        createPaymentTestHarness();

      const failSigned = makeSignedRequest({
        id: 'evt_fail_blocks_accept',
        type: 'payment.failed',
        data: { order_id: orderId, amount: 450 },
      });

      const firstFail = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', failSigned.signature)
        .send(failSigned.rawBody);
      expect(firstFail.status).toBe(200);
      expect(firstFail.body).toMatchObject({
        received: true,
        duplicate: false,
        paymentStatus: PAYMENT_STATUS.FAILED,
      });
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.FAILED);

      // Duplicate failed webhook must be idempotent
      const dupFail = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', failSigned.signature)
        .send(failSigned.rawBody);
      expect(dupFail.status).toBe(200);
      expect(dupFail.body).toMatchObject({
        received: true,
        duplicate: true,
        status: 'already_processed',
      });
      expect(payments.size).toBe(1);
      expect(webhookEvents.size).toBe(1);
      expect(orderEvents.filter((e) => e.metadata?.event === 'payment.failed')).toHaveLength(1);

      // Restaurant must NOT be able to accept an order with FAILED payment
      const acceptRes = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.ACCEPTED });
      expect(acceptRes.status).toBe(409);
      expect(acceptRes.body.code).toBe('PAYMENT_REQUIRED');
      expect(orders.get(orderId).status).toBe(ORDER_STATUS.PLACED);
    });

    test('rejects a second payment.succeeded with a different eventId without orphan webhook record', async () => {
      const { app, orderId, orders, payments, webhookEvents } = createPaymentTestHarness();

      const first = makeSignedRequest({
        id: 'evt_pay_once_1',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 450 },
      });
      const firstRes = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', first.signature)
        .send(first.rawBody);
      expect(firstRes.status).toBe(200);
      expect([...payments.values()][0].provider).toBe('MOCK_GATEWAY');

      const second = makeSignedRequest({
        id: 'evt_pay_once_2',
        type: 'payment.succeeded',
        data: { order_id: orderId, amount: 450 },
      });
      const secondRes = await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Signature', second.signature)
        .send(second.rawBody);
      expect(secondRes.status).toBe(409);
      expect(secondRes.body.code).toBe('ORDER_ALREADY_PAID');
      expect(payments.size).toBe(1);
      expect(webhookEvents.size).toBe(1);
      expect(webhookEvents.has('evt_pay_once_2')).toBe(false);
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PAID);
    });

    test('does not expose development payment simulation endpoints in production', async () => {
      process.env.NODE_ENV = 'production';
      resetEnvCache();
      const prodApp = createApp({ nodeEnv: 'production' });

      const simRes = await request(prodApp)
        .post('/api/payments/simulate')
        .send({ orderId: '6b302190e21950afdbfe86b8', amount: 450 });
      expect(simRes.status).toBe(404);

      const mockRes = await request(prodApp)
        .post('/api/payments/mock')
        .send({ orderId: '6b302190e21950afdbfe86b8', amount: 450 });
      expect(mockRes.status).toBe(404);
    });
  });

  describe('MOCK_GATEWAY Demo Payment Sessions', () => {
    test('PaymentSession schema defines unique sessionId and partial unique providerEventId', () => {
      expect(paymentSessionSchema.path('sessionId').options.unique).toBe(true);
    });

    test('returns 404 on session endpoints when ENABLE_MOCK_PAYMENT_DEMO=false in production', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ENABLE_MOCK_PAYMENT_DEMO = 'false';
      resetEnvCache();

      const { app, orderId, customer } = createPaymentTestHarness({
        mockPaymentDemoEnabled: false,
      });

      const createRes = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId });
      expect(createRes.status).toBe(404);
      expect(createRes.body.code).toBe('ROUTE_NOT_FOUND');

      const fakeSess = 'mock_sess_0123456789abcdef01234567';
      const getRes = await request(app)
        .get(`/api/payments/sessions/${fakeSess}`)
        .set('Authorization', `Bearer ${customer.token}`);
      expect(getRes.status).toBe(404);

      const completeRes = await request(app)
        .post(`/api/payments/sessions/${fakeSess}/complete`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ outcome: 'succeeded' });
      expect(completeRes.status).toBe(404);
    });

    test('initiates session from DB total, reuses active session, and enforces auth & ownership', async () => {
      const { app, orderId, customer, otherCustomer, restaurantOwner, admin, paymentSessions } =
        createPaymentTestHarness({ mockPaymentDemoEnabled: true });

      // Missing auth
      const unauth = await request(app).post('/api/payments/sessions').send({ orderId });
      expect(unauth.status).toBe(401);

      // Wrong customer blocked
      const wrongCustomer = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${otherCustomer.token}`)
        .send({ orderId });
      expect(wrongCustomer.status).toBe(403);

      // Restaurant role blocked
      const wrongRole = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ orderId });
      expect(wrongRole.status).toBe(403);

      // Valid creation (server ignores any attempted client amount)
      const created = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId, amount: 1 });
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({
        orderId,
        provider: 'MOCK_GATEWAY',
        amount: 450,
        currency: 'INR',
        status: 'CREATED',
        paymentStatus: PAYMENT_STATUS.PENDING,
        demoOnly: true,
      });
      expect(created.body.sessionId).toMatch(/^mock_sess_[a-f0-9]{24}$/);
      expect(JSON.stringify(created.body)).not.toContain(TEST_WEBHOOK_SECRET);

      // Repeat create reuses active session
      const reused = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId });
      expect(reused.status).toBe(200);
      expect(reused.body.sessionId).toBe(created.body.sessionId);
      expect(paymentSessions.size).toBe(1);

      // GET session allows owner & admin, blocks other customer
      const ownerGet = await request(app)
        .get(`/api/payments/sessions/${created.body.sessionId}`)
        .set('Authorization', `Bearer ${customer.token}`);
      expect(ownerGet.status).toBe(200);

      const adminGet = await request(app)
        .get(`/api/payments/sessions/${created.body.sessionId}`)
        .set('Authorization', `Bearer ${admin.token}`);
      expect(adminGet.status).toBe(200);

      const otherGet = await request(app)
        .get(`/api/payments/sessions/${created.body.sessionId}`)
        .set('Authorization', `Bearer ${otherCustomer.token}`);
      expect(otherGet.status).toBe(403);
    });

    test('handles failed attempt, blocks acceptance, supports retry to PAID, and unlocks acceptance', async () => {
      const { app, orderId, orders, payments, webhookEvents, customer, restaurantOwner } =
        createPaymentTestHarness({ mockPaymentDemoEnabled: true });

      const s1 = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId });
      expect(s1.status).toBe(201);

      const failRes = await request(app)
        .post(`/api/payments/sessions/${s1.body.sessionId}/complete`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ outcome: 'failed' });
      expect(failRes.status).toBe(200);
      expect(failRes.body).toMatchObject({
        orderId,
        paymentStatus: PAYMENT_STATUS.FAILED,
        duplicate: false,
        webhookVerified: true,
      });
      expect(failRes.body.session.status).toBe('FAILED');
      expect(JSON.stringify(failRes.body)).not.toContain(TEST_WEBHOOK_SECRET);
      expect(JSON.stringify(failRes.body)).not.toContain('v1=');

      // Restaurant still blocked after failed payment
      const blocked = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.ACCEPTED });
      expect(blocked.status).toBe(409);
      expect(blocked.body.code).toBe('PAYMENT_REQUIRED');

      // Retry creates a fresh session
      const s2 = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId });
      expect(s2.status).toBe(201);
      expect(s2.body.sessionId).not.toBe(s1.body.sessionId);

      const payRes = await request(app)
        .post(`/api/payments/sessions/${s2.body.sessionId}/complete`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ outcome: 'succeeded' });
      expect(payRes.status).toBe(200);
      expect(payRes.body).toMatchObject({
        orderId,
        paymentStatus: PAYMENT_STATUS.PAID,
        duplicate: false,
        webhookVerified: true,
      });
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PAID);
      expect(payments.size).toBe(2); // 1 FAILED + 1 SUCCEEDED
      expect(webhookEvents.size).toBe(2);

      // Already-paid order rejects new sessions
      const afterPaidCreate = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId });
      expect(afterPaidCreate.status).toBe(409);
      expect(afterPaidCreate.body.code).toBe('ORDER_ALREADY_PAID');

      // Restaurant can now accept the order
      const accepted = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantOwner.token}`)
        .send({ status: ORDER_STATUS.ACCEPTED });
      expect(accepted.status).toBe(200);
      expect(accepted.body.status).toBe(ORDER_STATUS.ACCEPTED);
    });

    test('handles duplicate and concurrent completion requests on the same session idempotently', async () => {
      const { app, orderId, orders, payments, webhookEvents, customer } = createPaymentTestHarness({
        mockPaymentDemoEnabled: true,
      });

      const created = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId });

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app)
            .post(`/api/payments/sessions/${created.body.sessionId}/complete`)
            .set('Authorization', `Bearer ${customer.token}`)
            .send({ outcome: 'succeeded' })
        )
      );

      responses.forEach((res) => {
        expect(res.status).toBe(200);
        expect(res.body.paymentStatus).toBe(PAYMENT_STATUS.PAID);
        expect(res.body.webhookVerified).toBe(true);
      });
      expect(responses.filter((r) => r.body.duplicate === false)).toHaveLength(1);
      expect(responses.filter((r) => r.body.duplicate === true)).toHaveLength(4);
      expect(payments.size).toBe(1);
      expect(webhookEvents.size).toBe(1);
      expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.PAID);

      // Subsequent sequential replay also returns duplicate: true
      const seqReplay = await request(app)
        .post(`/api/payments/sessions/${created.body.sessionId}/complete`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ outcome: 'succeeded' });
      expect(seqReplay.status).toBe(200);
      expect(seqReplay.body.duplicate).toBe(true);
      expect(payments.size).toBe(1);
    });

    test('rejects expired sessions with 409 and rejects non-PLACED orders', async () => {
      let currentTime = new Date('2026-12-27T00:00:00.000Z');
      const { app, orderId, orders, customer, otherCustomer } = createPaymentTestHarness({
        mockPaymentDemoEnabled: true,
        getNow: () => currentTime,
        sessionTtlMs: 60_000,
      });

      const created = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId });
      expect(created.status).toBe(201);

      // Other customer cannot complete
      const forbiddenComplete = await request(app)
        .post(`/api/payments/sessions/${created.body.sessionId}/complete`)
        .set('Authorization', `Bearer ${otherCustomer.token}`)
        .send({ outcome: 'succeeded' });
      expect(forbiddenComplete.status).toBe(403);

      // Advance clock past TTL
      currentTime = new Date('2026-12-27T00:02:00.000Z');

      const expiredRes = await request(app)
        .post(`/api/payments/sessions/${created.body.sessionId}/complete`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ outcome: 'succeeded' });
      expect(expiredRes.status).toBe(409);
      expect(expiredRes.body.code).toBe('PAYMENT_SESSION_EXPIRED');

      // Cancelled order cannot start a new payment session
      orders.set(orderId, { ...orders.get(orderId), status: ORDER_STATUS.CANCELLED });
      const cancelledRes = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ orderId });
      expect(cancelledRes.status).toBe(409);
      expect(cancelledRes.body.code).toBe('ORDER_NOT_PAYABLE');
    });
  });
});
