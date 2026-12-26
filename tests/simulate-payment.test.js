import {
  assertDevelopmentOnly,
  buildSimulatedWebhookRequest,
  parseSimulatorArgs,
  runPaymentSimulator,
} from '../scripts/simulate-payment.js';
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
});
