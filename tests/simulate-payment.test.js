import request from 'supertest';
import mongoose from 'mongoose';
import {
  assertDevelopmentOnly,
  buildSimulatedWebhookRequest,
  parseSimulatorArgs,
  runPaymentSimulator,
} from '../scripts/simulate-payment.js';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { createAuthenticate } from '../src/middleware/auth.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../src/modules/orders/order.constants.js';
import { createOrderService } from '../src/modules/orders/order.service.js';
import { createPaymentService } from '../src/modules/payments/payment.service.js';
import { verifyWebhookSignature } from '../src/modules/payments/webhookSignature.js';

const TEST_ORDER_ID = '6b2fed5f0d292853e5eae1d7';
const TEST_SECRET = 'whsec_test_simulator_secret_value';

describe('Development-only payment webhook simulator', () => {
  test('parses valid CLI arguments and defaults event type to payment.succeeded', () => {
    const parsed = parseSimulatorArgs([`--order-id=${TEST_ORDER_ID}`, '--amount=259'], 5000);

    expect(parsed.orderId).toBe(TEST_ORDER_ID);
    expect(parsed.amount).toBe(259);
    expect(parsed.eventType).toBe('payment.succeeded');
    expect(parsed.eventId).toMatch(/^evt_dev_/);
    expect(parsed.baseUrl).toBe('http://localhost:5000');
  });

  test('rejects missing/invalid order ID, negative amount, and unsupported event type', () => {
    expect(() => parseSimulatorArgs(['--order-id=bad-id', '--amount=100'])).toThrow(/order-id/i);
    expect(() => parseSimulatorArgs([`--order-id=${TEST_ORDER_ID}`, '--amount=-5'])).toThrow(
      /amount/i
    );
    expect(() =>
      parseSimulatorArgs([`--order-id=${TEST_ORDER_ID}`, '--amount=100', '--type=charge.refunded'])
    ).toThrow(/type/i);
  });

  test('strictly refuses production NODE_ENV and non-loopback target hosts', () => {
    expect(() =>
      assertDevelopmentOnly({ nodeEnv: 'production', baseUrl: 'http://localhost:5000' })
    ).toThrow(/production/i);

    expect(() =>
      assertDevelopmentOnly({
        nodeEnv: 'development',
        baseUrl: 'https://api.example.com',
      })
    ).toThrow(/non-loopback/i);

    expect(() =>
      assertDevelopmentOnly({ nodeEnv: 'development', baseUrl: 'http://127.0.0.1:5000' })
    ).not.toThrow();

    expect(() =>
      assertDevelopmentOnly({ nodeEnv: 'development', baseUrl: 'http://localhost:5000' })
    ).not.toThrow();
  });

  test('builds an exact HMAC-SHA256 signed webhook accepted by verifyWebhookSignature', () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const req = buildSimulatedWebhookRequest({
      orderId: TEST_ORDER_ID,
      amount: 259,
      eventType: 'payment.succeeded',
      eventId: 'evt_dev_unit_1',
      webhookSecret: TEST_SECRET,
      timestamp: nowSeconds,
    });

    expect(() =>
      verifyWebhookSignature({
        headerValue: req.headers['X-Signature'],
        rawBody: Buffer.from(req.rawBody, 'utf8'),
        secret: TEST_SECRET,
        nowSeconds,
      })
    ).not.toThrow();

    expect(JSON.parse(req.rawBody)).toEqual({
      id: 'evt_dev_unit_1',
      type: 'payment.succeeded',
      data: { order_id: TEST_ORDER_ID, amount: 259 },
    });
  });

  test('sends signed POST /api/payments/webhook without logging the secret or signature', async () => {
    const logs = [];
    const mockFetch = async (url, init) => {
      expect(url).toBe('http://localhost:5000/api/payments/webhook');
      expect(init.method).toBe('POST');
      expect(init.headers['X-Signature']).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            received: true,
            duplicate: false,
            eventId: 'evt_dev_unit_2',
            orderId: TEST_ORDER_ID,
            paymentStatus: 'PAID',
          });
        },
      };
    };

    const result = await runPaymentSimulator({
      argv: [`--order-id=${TEST_ORDER_ID}`, '--amount=259', '--event-id=evt_dev_unit_2'],
      envLoader: () => ({
        NODE_ENV: 'development',
        PORT: 5000,
        WEBHOOK_SECRET: TEST_SECRET,
      }),
      fetchImpl: mockFetch,
      log: { info: (msg) => logs.push(String(msg)) },
    });

    expect(result.status).toBe(200);
    expect(result.body.paymentStatus).toBe('PAID');
    const combinedLogs = logs.join('\n');
    expect(combinedLogs).not.toContain(TEST_SECRET);
    expect(combinedLogs).not.toContain('v1=');
  });

  test('executes full simulator -> signed webhook -> acceptance lifecycle against Express app', async () => {
    process.env.PORT = '5000';
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_URI = 'mongodb://localhost:27017/tomato-live-test';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';
    process.env.JWT_EXPIRES_IN = '1h';
    process.env.WEBHOOK_SECRET = TEST_SECRET;
    process.env.ENABLE_EVAL_ENDPOINT = 'false';
    resetEnvCache();

    const ownerId = new mongoose.Types.ObjectId().toString();
    const customerId = new mongoose.Types.ObjectId().toString();
    const restaurantId = new mongoose.Types.ObjectId().toString();
    const orderId = new mongoose.Types.ObjectId().toString();
    const ownerUser = {
      id: ownerId,
      _id: ownerId,
      name: 'Owner',
      email: 'o@s.io',
      role: ROLES.RESTAURANT,
    };
    const ownerToken = signAccessToken(ownerUser);

    const orders = new Map([
      [
        orderId,
        {
          id: orderId,
          _id: orderId,
          customerId,
          restaurantId,
          riderId: null,
          items: [{ itemId: 'm1', name: 'Masala Dosa', price: 259, quantity: 1, subtotal: 259 }],
          total: 259,
          status: ORDER_STATUS.PLACED,
          paymentStatus: PAYMENT_STATUS.PENDING,
          deliveryLocation: { lat: 17.493, lng: 78.399 },
        },
      ],
    ]);
    const payments = new Map();
    const webhookEvents = new Map();
    const orderEvents = [];

    const app = createApp({
      orderRouterOptions: {
        authenticate: createAuthenticate({
          UserModel: { findById: async (id) => (String(id) === ownerId ? ownerUser : null) },
        }),
        service: createOrderService({
          OrderModel: {
            findById: async (id) => orders.get(String(id)) ?? null,
            findOneAndUpdate: async (filter, update) => {
              const cur = orders.get(String(filter._id));
              if (!cur || (filter.status && cur.status !== filter.status)) return null;
              const next = { ...cur, ...update.$set };
              orders.set(cur.id, next);
              return next;
            },
          },
          OrderEventModel: {
            create: async (docs) => {
              orderEvents.push(docs[0]);
              return docs;
            },
          },
          RestaurantModel: {
            findById: async (id) =>
              String(id) === restaurantId ? { id: restaurantId, ownerId } : null,
          },
          runInTransaction: async (fn) => fn(null),
        }),
      },
      paymentRouterOptions: {
        service: createPaymentService({
          OrderModel: {
            findById: async (id) => orders.get(String(id)) ?? null,
            findOneAndUpdate: async (filter, update) => {
              const cur = orders.get(String(filter._id));
              if (!cur) return null;
              if (filter.paymentStatus?.$ne && cur.paymentStatus === filter.paymentStatus.$ne) {
                return null;
              }
              const next = { ...cur, ...update.$set };
              orders.set(cur.id, next);
              return next;
            },
          },
          OrderEventModel: {
            create: async (docs) => {
              orderEvents.push(docs[0]);
              return docs;
            },
          },
          PaymentModel: {
            create: async (docs) => {
              const p = { ...docs[0], id: new mongoose.Types.ObjectId().toString() };
              payments.set(p.id, p);
              return [p];
            },
          },
          WebhookEventModel: {
            findOne: async ({ providerEventId }) => webhookEvents.get(providerEventId) ?? null,
            create: async (docs) => {
              const rec = {
                ...docs[0],
                async save() {
                  webhookEvents.set(this.providerEventId, this);
                },
              };
              webhookEvents.set(rec.providerEventId, rec);
              return [rec];
            },
          },
          runInTransaction: async (fn) => fn(null),
        }),
      },
    });

    const supertestFetch = async (url, init) => {
      const { pathname } = new URL(url);
      const res = await request(app)
        .post(pathname)
        .set('Content-Type', init.headers['Content-Type'])
        .set('X-Signature', init.headers['X-Signature'])
        .send(init.body);
      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        async text() {
          return JSON.stringify(res.body);
        },
      };
    };

    const envLoader = () => ({
      NODE_ENV: 'development',
      PORT: 5000,
      WEBHOOK_SECRET: TEST_SECRET,
    });
    const silentLog = { info: () => {} };

    // 1. Failed payment keeps acceptance blocked
    const failResult = await runPaymentSimulator({
      argv: [
        `--order-id=${orderId}`,
        '--amount=259',
        '--type=payment.failed',
        '--event-id=evt_sim_f1',
      ],
      envLoader,
      fetchImpl: supertestFetch,
      log: silentLog,
    });
    expect(failResult.status).toBe(200);
    expect(orders.get(orderId).paymentStatus).toBe(PAYMENT_STATUS.FAILED);

    const blockedAfterFail = await request(app)
      .post(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: ORDER_STATUS.ACCEPTED });
    expect(blockedAfterFail.status).toBe(409);
    expect(blockedAfterFail.body.code).toBe('PAYMENT_REQUIRED');

    // 2. Valid payment.succeeded enables restaurant acceptance
    const okResult = await runPaymentSimulator({
      argv: [`--order-id=${orderId}`, '--amount=259', '--event-id=evt_sim_ok1'],
      envLoader,
      fetchImpl: supertestFetch,
      log: silentLog,
    });
    expect(okResult.status).toBe(200);
    expect(okResult.body.paymentStatus).toBe(PAYMENT_STATUS.PAID);

    // 3. Replaying the same event ID is idempotent
    const replayResult = await runPaymentSimulator({
      argv: [`--order-id=${orderId}`, '--amount=259', '--event-id=evt_sim_ok1'],
      envLoader,
      fetchImpl: supertestFetch,
      log: silentLog,
    });
    expect(replayResult.status).toBe(200);
    expect(replayResult.body.duplicate).toBe(true);
    expect(payments.size).toBe(2); // 1 failed + 1 succeeded

    // 4. Restaurant can now accept the order
    const accepted = await request(app)
      .post(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: ORDER_STATUS.ACCEPTED });
    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe(ORDER_STATUS.ACCEPTED);

    resetEnvCache();
  });
});
