import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp, parseCorsOrigins } from '../src/app.js';
import { startServer } from '../src/server.js';
import { startDispatchWorker } from '../src/workers/dispatch.worker.js';
import { startOfferExpiryWorker } from '../src/workers/offerExpiry.worker.js';
import { startRiderPresenceWorker } from '../src/workers/riderPresence.worker.js';

function createFakeWorkerHandle(name, events) {
  return {
    name,
    stop: jest.fn(async () => {
      events.push(`stop:${name}`);
    }),
  };
}

function createFakeBullWorker() {
  const listeners = new Map();
  return {
    on: jest.fn((event, handler) => {
      listeners.set(event, handler);
    }),
    close: jest.fn(async () => {}),
    _listeners: listeners,
  };
}

function createFakeRedisConnection() {
  return {
    quit: jest.fn(async () => {}),
    disconnect: jest.fn(),
  };
}

const baseEnv = {
  PORT: 0,
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://localhost:27017/tomato-live-test',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'test-jwt-secret-key-at-least-32-characters-long',
  JWT_EXPIRES_IN: '1h',
  WEBHOOK_SECRET: 'whsec_aiopen_r2_test',
  ENABLE_EVAL_ENDPOINT: false,
  RUN_WORKERS_IN_PROCESS: true,
  CORS_ORIGIN: 'https://tomato-live.vercel.app',
};

describe('Combined startup, worker initialization, and production CORS', () => {
  test('starts HTTP API and all 3 workers in one process and shuts down cleanly', async () => {
    const events = [];
    const dispatchHandle = createFakeWorkerHandle('dispatch', events);
    const expiryHandle = createFakeWorkerHandle('offer-expiry', events);
    const presenceHandle = createFakeWorkerHandle('rider-presence', events);

    const trackingGateway = {
      shutdown: jest.fn(async () => {
        events.push('shutdown:tracking');
      }),
    };
    const closeQueuesFn = jest.fn(async () => {
      events.push('close:queues');
    });
    const connectMongoFn = jest.fn(async () => {
      events.push('connect:mongo');
    });
    const disconnectMongoFn = jest.fn(async () => {
      events.push('disconnect:mongo');
    });
    const connectRedisFn = jest.fn(async () => {
      events.push('connect:redis');
    });
    const disconnectRedisFn = jest.fn(async () => {
      events.push('disconnect:redis');
    });

    const instance = await startServer({
      env: baseEnv,
      includeWorkers: true,
      connectMongoFn,
      disconnectMongoFn,
      connectRedisFn,
      disconnectRedisFn,
      trackingGateway,
      closeQueuesFn,
      createAppFn: (opts) =>
        createApp({
          ...opts,
          healthCheckers: {
            checkMongo: async () => ({ status: 'up', state: 'connected' }),
            checkRedis: async () => ({ status: 'up', state: 'ready' }),
          },
        }),
      startDispatchWorkerFn: jest.fn(async () => {
        events.push('start:dispatch');
        return dispatchHandle;
      }),
      startOfferExpiryWorkerFn: jest.fn(async () => {
        events.push('start:offer-expiry');
        return expiryHandle;
      }),
      startRiderPresenceWorkerFn: jest.fn(async () => {
        events.push('start:rider-presence');
        return presenceHandle;
      }),
      exitOnShutdown: false,
    });

    expect(instance.workers).toHaveLength(3);
    expect(events.slice(0, 5)).toEqual([
      'connect:mongo',
      'connect:redis',
      'start:dispatch',
      'start:offer-expiry',
      'start:rider-presence',
    ]);

    const port = instance.server.address().port;
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(healthRes.status).toBe(200);
    const body = await healthRes.json();
    expect(body.data.status).toBe('ok');

    await instance.shutdown('SIGTERM', 0);

    // Reverse worker shutdown order, then tracking, queues, Redis, MongoDB.
    expect(events.slice(5)).toEqual([
      'stop:rider-presence',
      'stop:offer-expiry',
      'stop:dispatch',
      'shutdown:tracking',
      'close:queues',
      'disconnect:redis',
      'disconnect:mongo',
    ]);
  });

  test('supports API-only mode when includeWorkers is false', async () => {
    const startDispatchWorkerFn = jest.fn();
    const startOfferExpiryWorkerFn = jest.fn();
    const startRiderPresenceWorkerFn = jest.fn();

    const instance = await startServer({
      env: { ...baseEnv, RUN_WORKERS_IN_PROCESS: false },
      connectMongoFn: jest.fn(async () => {}),
      disconnectMongoFn: jest.fn(async () => {}),
      connectRedisFn: jest.fn(async () => {}),
      disconnectRedisFn: jest.fn(async () => {}),
      trackingGateway: { shutdown: jest.fn(async () => {}) },
      closeQueuesFn: jest.fn(async () => {}),
      startDispatchWorkerFn,
      startOfferExpiryWorkerFn,
      startRiderPresenceWorkerFn,
      exitOnShutdown: false,
    });

    expect(instance.workers).toHaveLength(0);
    expect(startDispatchWorkerFn).not.toHaveBeenCalled();
    expect(startOfferExpiryWorkerFn).not.toHaveBeenCalled();
    expect(startRiderPresenceWorkerFn).not.toHaveBeenCalled();

    await instance.shutdown('SIGINT', 0);
  });

  test('cleans up already-started workers and connections if a worker fails to start', async () => {
    const events = [];
    const dispatchHandle = createFakeWorkerHandle('dispatch', events);

    await expect(
      startServer({
        env: baseEnv,
        includeWorkers: true,
        connectMongoFn: jest.fn(async () => events.push('connect:mongo')),
        disconnectMongoFn: jest.fn(async () => events.push('disconnect:mongo')),
        connectRedisFn: jest.fn(async () => events.push('connect:redis')),
        disconnectRedisFn: jest.fn(async () => events.push('disconnect:redis')),
        trackingGateway: { shutdown: jest.fn(async () => events.push('shutdown:tracking')) },
        closeQueuesFn: jest.fn(async () => events.push('close:queues')),
        startDispatchWorkerFn: jest.fn(async () => {
          events.push('start:dispatch');
          return dispatchHandle;
        }),
        startOfferExpiryWorkerFn: jest.fn(async () => {
          throw new Error('Redis BullMQ connection failed');
        }),
        startRiderPresenceWorkerFn: jest.fn(),
        exitOnShutdown: false,
      })
    ).rejects.toThrow('Redis BullMQ connection failed');

    expect(events).toEqual([
      'connect:mongo',
      'connect:redis',
      'start:dispatch',
      'stop:dispatch',
      'shutdown:tracking',
      'close:queues',
      'disconnect:redis',
      'disconnect:mongo',
    ]);
  });

  test('worker starter functions initialize and stop cleanly & idempotently', async () => {
    const fakeConnA = createFakeRedisConnection();
    const fakeWorkerA = createFakeBullWorker();
    const sweepUnassignedReadyOrders = jest.fn(async () => ({
      skipped: false,
      checkedCount: 0,
      recoveredCount: 0,
      recoveredOrderIds: [],
    }));
    const dispatch = await startDispatchWorker({
      redisUrl: 'redis://localhost:6379',
      readyRecoveryIntervalMs: 60_000,
      runInitialRecoverySweep: true,
      createConnection: () => fakeConnA,
      WorkerClass: jest.fn(() => fakeWorkerA),
      dispatchService: {
        dispatchOrder: jest.fn(async () => ({ ok: true })),
        sweepUnassignedReadyOrders,
      },
    });
    expect(dispatch.name).toBe('dispatch');
    expect(sweepUnassignedReadyOrders).toHaveBeenCalledTimes(1);
    await dispatch.stop();
    await dispatch.stop(); // idempotent
    expect(fakeWorkerA.close).toHaveBeenCalledTimes(1);
    expect(fakeConnA.quit).toHaveBeenCalledTimes(1);

    const fakeConnB = createFakeRedisConnection();
    const fakeWorkerB = createFakeBullWorker();
    const expiry = await startOfferExpiryWorker({
      redisUrl: 'redis://localhost:6379',
      sweepIntervalMs: 60_000,
      runInitialSweep: true,
      createConnection: () => fakeConnB,
      WorkerClass: jest.fn(() => fakeWorkerB),
      dispatchService: {
        sweepExpiredOffers: jest.fn(async () => ({ expiredCount: 0 })),
        expireOffer: jest.fn(async () => ({ expired: true })),
      },
    });
    expect(expiry.name).toBe('offer-expiry');
    await expiry.stop();
    await expiry.stop();
    expect(fakeWorkerB.close).toHaveBeenCalledTimes(1);
    expect(fakeConnB.quit).toHaveBeenCalledTimes(1);

    const locationService = {
      markInactiveRidersOffline: jest.fn(async () => ({
        skipped: false,
        checkedCount: 0,
        markedOffline: [],
      })),
    };
    const presence = await startRiderPresenceWorker({
      sweepIntervalMs: 60_000,
      runInitialSweep: true,
      locationService,
    });
    expect(presence.name).toBe('rider-presence');
    expect(locationService.markInactiveRidersOffline).toHaveBeenCalledTimes(1);
    await presence.stop();
    await presence.stop();
  });

  test('enforces CORS_ORIGIN allowlist in production while allowing non-browser requests', async () => {
    expect(parseCorsOrigins('https://a.vercel.app/, http://localhost:5173 ')).toEqual([
      'https://a.vercel.app',
      'http://localhost:5173',
    ]);

    const app = createApp({
      corsOrigin: 'https://tomato-live.vercel.app,http://localhost:5173',
      nodeEnv: 'production',
      healthCheckers: {
        checkMongo: async () => ({ status: 'up', state: 'connected' }),
        checkRedis: async () => ({ status: 'up', state: 'ready' }),
      },
    });

    const allowed = await request(app)
      .get('/api/health')
      .set('Origin', 'https://tomato-live.vercel.app');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://tomato-live.vercel.app');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect(allowed.headers['access-control-expose-headers']).toContain('X-Idempotent-Replay');
    expect(allowed.headers['access-control-expose-headers']).toContain('X-Request-Id');

    const preflight = await request(app)
      .options('/api/orders')
      .set('Origin', 'https://tomato-live.vercel.app')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type,idempotency-key');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://tomato-live.vercel.app');
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
    expect(preflight.headers['access-control-allow-headers']).toContain('idempotency-key');

    const denied = await request(app).get('/api/health').set('Origin', 'https://evil.example.com');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();

    // Non-browser requests (Render health check, webhooks) have no Origin header.
    const noOrigin = await request(app).get('/api/health');
    expect(noOrigin.status).toBe(200);

    // Production with empty CORS_ORIGIN blocks cross-origin browser requests.
    const lockedApp = createApp({
      corsOrigin: '',
      nodeEnv: 'production',
      healthCheckers: {
        checkMongo: async () => ({ status: 'up', state: 'connected' }),
        checkRedis: async () => ({ status: 'up', state: 'ready' }),
      },
    });
    const blocked = await request(lockedApp)
      .get('/api/health')
      .set('Origin', 'https://anywhere.example.com');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
