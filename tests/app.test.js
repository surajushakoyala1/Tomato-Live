import request from 'supertest';
import { createApp } from '../src/app.js';
import { ApiError } from '../src/utils/ApiError.js';

describe('Express application foundation', () => {
  test('returns 200 service metadata for GET / with or without query parameters', async () => {
    const app = createApp();

    const expectedBody = {
      success: true,
      service: 'tomato-live-api',
      status: 'up',
      health: '/api/health',
      docs: '/docs',
      openapi: '/docs.json',
    };

    const rootResponse = await request(app).get('/');
    expect(rootResponse.status).toBe(200);
    expect(rootResponse.body).toEqual(expectedBody);

    const queryResponse = await request(app).get('/?utm_source=chatgpt.com');
    expect(queryResponse.status).toBe(200);
    expect(queryResponse.body).toEqual(expectedBody);
  });

  test('returns consistent 404 JSON response for unknown routes', async () => {
    const app = createApp();

    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      code: 'ROUTE_NOT_FOUND',
      message: 'Route GET /api/does-not-exist not found',
    });
    expect(response.body.requestId).toBeDefined();
    expect(response.headers['x-request-id']).toBe(response.body.requestId);
  });

  test('preserves incoming X-Request-Id header', async () => {
    const app = createApp();

    const response = await request(app).get('/api/unknown').set('X-Request-Id', 'req-custom-123');

    expect(response.headers['x-request-id']).toBe('req-custom-123');
    expect(response.body.requestId).toBe('req-custom-123');
  });

  test('sets Helmet security headers and hides x-powered-by', async () => {
    const app = createApp({
      healthCheckers: {
        checkMongo: async () => ({ status: 'up', state: 'connected' }),
        checkRedis: async () => ({ status: 'up', state: 'ready' }),
      },
    });

    const response = await request(app).get('/api/health');

    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  test('returns 400 INVALID_JSON on malformed JSON payload for standard routes', async () => {
    const app = createApp({
      customRoutes: (instance) => {
        instance.post('/api/test-json', (req, res) => res.json({ received: req.body }));
      },
    });

    const response = await request(app)
      .post('/api/test-json')
      .set('Content-Type', 'application/json')
      .send('{bad json');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      success: false,
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body',
    });
  });

  test('does NOT consume raw body on /api/payments/webhook with global JSON parser', async () => {
    const rawPayload = '{"event":"payment.succeeded","orderId":"ord_123"}';
    let receivedRaw = null;

    const app = createApp({
      paymentRouterOptions: {
        getWebhookSecret: () => 'whsec_test_raw_body',
        service: {
          async processWebhookEvent({ rawBody }) {
            receivedRaw = rawBody;
            return { statusCode: 200, body: { received: true } };
          },
        },
      },
    });

    const response = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .send(rawPayload);

    // Proves global express.json() did not swallow the body and webhook signature verification ran on raw bytes.
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('MISSING_SIGNATURE');
    expect(receivedRaw).toBeNull();
  });

  test('handles operational ApiError through centralized error middleware', async () => {
    const app = createApp({
      customRoutes: (instance) => {
        instance.get('/api/test-error', (_req, _res, next) => {
          next(ApiError.conflict('Duplicate order detected', { key: 'abc' }, 'ORDER_DUPLICATE'));
        });
      },
    });

    const response = await request(app).get('/api/test-error');

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      success: false,
      code: 'ORDER_DUPLICATE',
      message: 'Duplicate order detected',
      details: { key: 'abc' },
    });
  });

  test('masks unexpected error message in production', async () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
      const app = createApp({
        customRoutes: (instance) => {
          instance.get('/api/test-crash', () => {
            throw new Error('sensitive db connection string');
          });
        },
      });

      const response = await request(app).get('/api/test-crash');

      expect(response.status).toBe(500);
      expect(response.body.message).toBe('Internal server error');
      expect(response.body.code).toBe('INTERNAL_ERROR');
      expect(response.body.stack).toBeUndefined();
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });
});
