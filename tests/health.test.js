import request from 'supertest';
import { createApp } from '../src/app.js';

describe('GET /api/health', () => {
  test('returns 200 and up status when MongoDB and Redis are healthy', async () => {
    const app = createApp({
      healthCheckers: {
        checkMongo: async () => ({ status: 'up', state: 'connected', latencyMs: 12 }),
        checkRedis: async () => ({ status: 'up', state: 'ready', latencyMs: 3 }),
      },
    });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('ok');
    expect(response.body.data.services.application.status).toBe('up');
    expect(response.body.data.services.mongodb).toEqual({
      status: 'up',
      state: 'connected',
      latencyMs: 12,
    });
    expect(response.body.data.services.redis).toEqual({
      status: 'up',
      state: 'ready',
      latencyMs: 3,
    });
    expect(typeof response.body.data.timestamp).toBe('string');
    expect(typeof response.body.data.uptimeSeconds).toBe('number');
    expect(response.headers['x-request-id']).toBeDefined();
  });

  test('returns 503 and degraded status when MongoDB is down', async () => {
    const app = createApp({
      healthCheckers: {
        checkMongo: async () => ({ status: 'down', state: 'disconnected' }),
        checkRedis: async () => ({ status: 'up', state: 'ready', latencyMs: 2 }),
      },
    });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(503);
    expect(response.body.success).toBe(false);
    expect(response.body.data.status).toBe('degraded');
    expect(response.body.data.services.mongodb.status).toBe('down');
    expect(response.body.data.services.redis.status).toBe('up');
  });

  test('returns 503 and degraded status when Redis is down', async () => {
    const app = createApp({
      healthCheckers: {
        checkMongo: async () => ({ status: 'up', state: 'connected', latencyMs: 8 }),
        checkRedis: async () => ({ status: 'down', state: 'disconnected' }),
      },
    });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(503);
    expect(response.body.success).toBe(false);
    expect(response.body.data.status).toBe('degraded');
    expect(response.body.data.services.mongodb.status).toBe('up');
    expect(response.body.data.services.redis.status).toBe('down');
  });
});
