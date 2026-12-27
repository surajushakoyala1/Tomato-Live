import http from 'node:http';
import { EventEmitter } from 'node:events';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { createAuthenticate } from '../src/middleware/auth.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../src/modules/orders/order.constants.js';
import {
  createEtaService,
  createHaversineEtaProvider,
} from '../src/modules/tracking/eta.service.js';
import { TRACKING_EVENTS } from '../src/modules/tracking/tracking.constants.js';
import { createTrackingService } from '../src/modules/tracking/tracking.service.js';
import { createTrackingGateway, formatSseEvent } from '../src/realtime/trackingGateway.js';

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

function createInMemoryPubSub() {
  const emitter = new EventEmitter();

  const publisher = {
    async publish(channel, message) {
      emitter.emit('pmessage', 'tracking:order:*', channel, message);
      return 1;
    },
  };

  function createSubscriber() {
    const sub = new EventEmitter();
    sub.connect = async () => {};
    sub.psubscribe = async () => {
      emitter.on('pmessage', (pattern, channel, message) => {
        sub.emit('pmessage', pattern, channel, message);
      });
    };
    sub.punsubscribe = async () => {};
    sub.quit = async () => {};
    sub.disconnect = () => {};
    return sub;
  }

  return { publisher, createSubscriber };
}

function parseSseFrames(raw) {
  return raw
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block && !block.startsWith(':') && !block.startsWith('retry:'))
    .map((block) => {
      const result = {};
      for (const line of block.split('\n')) {
        if (line.startsWith('id: ')) {
          result.id = line.slice(4);
        } else if (line.startsWith('event: ')) {
          result.event = line.slice(7);
        } else if (line.startsWith('data: ')) {
          result.data = JSON.parse(line.slice(6));
        }
      }
      return result;
    });
}

function openSseStream(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          ...headers,
        },
      },
      (res) => {
        const state = {
          req,
          res,
          raw: '',
          ended: false,
          endWaiters: [],
          waiters: [],
          getEvents: () => parseSseFrames(state.raw),
          waitForEnd(timeoutMs = 2000) {
            if (state.ended || res.readableEnded) {
              return Promise.resolve();
            }
            return new Promise((resEnd, rejEnd) => {
              const timer = setTimeout(
                () => rejEnd(new Error('Timed out waiting for SSE stream end')),
                timeoutMs
              );
              state.endWaiters.push({ resolve: resEnd, timer });
            });
          },
          waitForEvent(eventName, timeoutMs = 2000) {
            const existing = parseSseFrames(state.raw).find((e) => e.event === eventName);
            if (existing) {
              return Promise.resolve(existing);
            }
            return new Promise((resWait, rejWait) => {
              const timer = setTimeout(
                () => rejWait(new Error(`Timed out waiting for SSE event '${eventName}'`)),
                timeoutMs
              );
              state.waiters.push({ eventName, resolve: resWait, timer });
            });
          },
          close() {
            req.destroy();
          },
        };

        res.on('data', (chunk) => {
          state.raw += chunk.toString('utf8');
          const events = parseSseFrames(state.raw);
          state.waiters = state.waiters.filter((waiter) => {
            const match = events.find((e) => e.event === waiter.eventName);
            if (match) {
              clearTimeout(waiter.timer);
              waiter.resolve(match);
              return false;
            }
            return true;
          });
        });

        res.on('end', () => {
          state.ended = true;
          for (const waiter of state.endWaiters) {
            clearTimeout(waiter.timer);
            waiter.resolve();
          }
          state.endWaiters = [];
        });

        resolve(state);
      }
    );

    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') {
        reject(err);
      }
    });
    req.end();
  });
}

async function createTrackingTestHarness({
  heartbeatIntervalMs = 60_000,
  failSubscriber = false,
  failPublisher = false,
} = {}) {
  const users = new Map();
  const orders = new Map();
  const riderLocations = new Map();
  const pubsub = createInMemoryPubSub();

  function addUser(name, role) {
    const id = new mongoose.Types.ObjectId().toString();
    const user = { id, _id: id, name, email: `${name}@test.com`, role };
    users.set(id, user);
    return { user, token: signAccessToken(user) };
  }

  const customer = addUser('customer', ROLES.CUSTOMER);
  const otherCustomer = addUser('other', ROLES.CUSTOMER);
  const restaurant = addUser('restaurant', ROLES.RESTAURANT);
  const rider = addUser('rider', ROLES.RIDER);
  const admin = addUser('admin', ROLES.ADMIN);

  const orderId = new mongoose.Types.ObjectId().toString();
  orders.set(orderId, {
    id: orderId,
    _id: orderId,
    customerId: customer.user.id,
    restaurantId: new mongoose.Types.ObjectId().toString(),
    riderId: rider.user.id,
    status: ORDER_STATUS.PICKED_UP,
    paymentStatus: PAYMENT_STATUS.PAID,
    deliveryLocation: { lat: 17.515, lng: 78.42 },
    updatedAt: new Date().toISOString(),
  });

  riderLocations.set(rider.user.id, {
    riderId: rider.user.id,
    lat: 17.493,
    lng: 78.399,
    heading: 120,
    speed: 25,
    status: 'ONLINE',
    isOnline: true,
    lastSeen: new Date().toISOString(),
  });

  const gateway = createTrackingGateway({
    getPublisherClient: () =>
      failPublisher
        ? {
            async publish() {
              throw new Error('Redis publish unavailable');
            },
          }
        : pubsub.publisher,
    createSubscriberClient: () =>
      failSubscriber
        ? {
            on() {},
            async connect() {
              throw new Error('Redis subscriber unavailable');
            },
          }
        : pubsub.createSubscriber(),
    heartbeatIntervalMs,
  });

  const etaService = createEtaService({
    provider: createHaversineEtaProvider({ roadFactor: 1.35, defaultSpeedKmh: 22 }),
  });

  const trackingService = createTrackingService({
    OrderModel: {
      async findById(id) {
        return orders.get(String(id)) ?? null;
      },
      async find(filter) {
        return [...orders.values()].filter(
          (o) =>
            String(o.riderId) === String(filter.riderId) && filter.status.$in.includes(o.status)
        );
      },
    },
    locationService: {
      async getRiderLocation(id) {
        return riderLocations.get(String(id)) ?? null;
      },
    },
    eta: etaService,
    gateway,
  });

  const authenticate = createAuthenticate({
    UserModel: {
      async findById(id) {
        return users.get(String(id)) ?? null;
      },
    },
  });

  const app = createApp({
    orderRouterOptions: {
      authenticate,
      trackingOptions: {
        service: trackingService,
        gateway,
        enableRedisSubscriber: true,
      },
    },
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    app,
    server,
    port,
    gateway,
    etaService,
    trackingService,
    orderId,
    orders,
    customer,
    otherCustomer,
    restaurant,
    rider,
    admin,
    async cleanup() {
      await gateway.shutdown();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

describe('Phase 7 – Real-Time Order Tracking (SSE)', () => {
  beforeEach(() => {
    setupTestEnv();
  });

  afterEach(() => {
    resetEnvCache();
  });

  test('formats SSE events and calculates approximate ETA transparently', async () => {
    const formatted = formatSseEvent({
      id: '123',
      event: TRACKING_EVENTS.RIDER_LOCATION,
      data: { lat: 17.493, lng: 78.399, etaMinutes: 8 },
    });
    expect(formatted).toBe(
      'id: 123\nevent: rider.location\ndata: {"lat":17.493,"lng":78.399,"etaMinutes":8}\n\n'
    );

    const etaService = createEtaService();
    const result = await etaService.estimateEta({
      from: { lat: 17.493, lng: 78.399 },
      to: { lat: 17.515, lng: 78.42 },
      speedKmh: 25,
    });
    expect(result.approximate).toBe(true);
    expect(result.method).toBe('haversine_approximation');
    expect(result.estimatedDistanceKm).toBeGreaterThan(result.straightLineDistanceKm);
    expect(result.etaMinutes).toBeGreaterThanOrEqual(1);
  });

  test('blocks unauthorized subscriptions (missing token, wrong customer, restaurant, rider, unknown order)', async () => {
    const harness = await createTrackingTestHarness();
    try {
      const { app, orderId, otherCustomer, restaurant, rider, customer } = harness;

      const noAuth = await request(app).get(`/api/orders/${orderId}/track`);
      expect(noAuth.status).toBe(401);
      expect(noAuth.body.code).toBe('UNAUTHORIZED');

      for (const actor of [otherCustomer, restaurant, rider]) {
        const res = await request(app)
          .get(`/api/orders/${orderId}/track`)
          .set('Authorization', `Bearer ${actor.token}`);
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN');
      }

      const missing = await request(app)
        .get(`/api/orders/${new mongoose.Types.ObjectId().toString()}/track`)
        .set('Authorization', `Bearer ${customer.token}`);
      expect(missing.status).toBe(404);
      expect(missing.body.code).toBe('ORDER_NOT_FOUND');
    } finally {
      await harness.cleanup();
    }
  });

  test('delivers initial snapshot, live rider.location, delivery.eta, order.status, and rider.assigned events', async () => {
    const harness = await createTrackingTestHarness();
    let stream = null;
    try {
      const { port, orderId, orders, customer, rider, trackingService } = harness;

      stream = await openSseStream(port, `/api/orders/${orderId}/track`, {
        Authorization: `Bearer ${customer.token}`,
        'Last-Event-ID': 'evt-prev-1',
      });

      expect(stream.res.statusCode).toBe(200);
      expect(stream.res.headers['content-type']).toMatch(/text\/event-stream/);
      expect(stream.res.headers['cache-control']).toContain('no-cache');

      // Initial snapshot sent immediately
      const initStatus = await stream.waitForEvent(TRACKING_EVENTS.ORDER_STATUS);
      expect(initStatus.data.status).toBe(ORDER_STATUS.PICKED_UP);

      const initAssigned = await stream.waitForEvent(TRACKING_EVENTS.RIDER_ASSIGNED);
      expect(initAssigned.data.riderId).toBe(rider.user.id);

      const initLoc = await stream.waitForEvent(TRACKING_EVENTS.RIDER_LOCATION);
      expect(initLoc.data.lat).toBe(17.493);
      expect(initLoc.data.lng).toBe(78.399);

      const initEta = await stream.waitForEvent(TRACKING_EVENTS.DELIVERY_ETA);
      expect(initEta.data.approximate).toBe(true);

      // Reconnection comment acknowledged
      expect(stream.raw).toContain('retry: 3000');
      expect(stream.raw).toContain(': reconnected after evt-prev-1');

      // Live rider location update broadcast via Pub/Sub
      await trackingService.publishRiderLocationForActiveOrders({
        riderId: rider.user.id,
        location: {
          lat: 17.505,
          lng: 78.41,
          heading: 135,
          speed: 30,
          lastSeen: new Date().toISOString(),
        },
      });

      // Live order status update broadcast via Pub/Sub
      orders.get(orderId).status = ORDER_STATUS.DELIVERED;
      await trackingService.publishOrderStatus({
        order: orders.get(orderId),
        previousStatus: ORDER_STATUS.PICKED_UP,
      });

      await new Promise((resolve) => setTimeout(resolve, 100));
      const allEvents = stream.getEvents();

      expect(
        allEvents.some((e) => e.event === TRACKING_EVENTS.RIDER_LOCATION && e.data.lat === 17.505)
      ).toBe(true);
      expect(
        allEvents.some(
          (e) =>
            e.event === TRACKING_EVENTS.ORDER_STATUS && e.data.status === ORDER_STATUS.DELIVERED
        )
      ).toBe(true);
      expect(
        allEvents.filter((e) => e.event === TRACKING_EVENTS.DELIVERY_ETA).length
      ).toBeGreaterThanOrEqual(2);
    } finally {
      stream?.close();
      await harness.cleanup();
    }
  });

  test('broadcasts to multiple concurrent subscribers and cleans up on disconnect', async () => {
    const harness = await createTrackingTestHarness();
    let stream1 = null;
    let stream2 = null;
    try {
      const { port, orderId, customer, admin, gateway } = harness;

      stream1 = await openSseStream(port, `/api/orders/${orderId}/track`, {
        Authorization: `Bearer ${customer.token}`,
      });
      stream2 = await openSseStream(port, `/api/orders/${orderId}/track`, {
        Authorization: `Bearer ${admin.token}`,
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(gateway.getSubscriberCount(orderId)).toBe(2);

      await gateway.publishEvent(orderId, TRACKING_EVENTS.RIDER_LOCATION, {
        lat: 17.51,
        lng: 78.415,
        etaMinutes: 4,
      });

      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(stream1.getEvents().some((e) => e.data?.lat === 17.51)).toBe(true);
      expect(stream2.getEvents().some((e) => e.data?.lat === 17.51)).toBe(true);

      // Disconnect first subscriber and verify cleanup
      stream1.close();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(gateway.getSubscriberCount(orderId)).toBe(1);

      // Disconnect second subscriber and verify empty room removal
      stream2.close();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(gateway.getSubscriberCount(orderId)).toBe(0);
    } finally {
      stream1?.close();
      stream2?.close();
      await harness.cleanup();
    }
  });

  test('rejects expired JWT token with 401 TOKEN_EXPIRED before opening SSE headers', async () => {
    const harness = await createTrackingTestHarness();
    try {
      const { app, orderId, customer } = harness;
      const expiredToken = signAccessToken(customer.user, { expiresIn: '-10s' });

      const res = await request(app)
        .get(`/api/orders/${orderId}/track`)
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('TOKEN_EXPIRED');
    } finally {
      await harness.cleanup();
    }
  });

  test('closes completed order streams cleanly after snapshot and after live DELIVERED transition', async () => {
    const harness = await createTrackingTestHarness();
    let stream1 = null;
    let stream2 = null;
    try {
      const { port, orderId, orders, customer, gateway, trackingService } = harness;

      // Live transition to DELIVERED ends active stream cleanly
      stream1 = await openSseStream(port, `/api/orders/${orderId}/track`, {
        Authorization: `Bearer ${customer.token}`,
      });
      await stream1.waitForEvent(TRACKING_EVENTS.ORDER_STATUS);
      expect(gateway.getSubscriberCount(orderId)).toBe(1);

      orders.get(orderId).status = ORDER_STATUS.DELIVERED;
      await trackingService.publishOrderStatus({
        order: orders.get(orderId),
        previousStatus: ORDER_STATUS.PICKED_UP,
      });

      await stream1.waitForEnd();
      expect(stream1.getEvents().some((e) => e.data?.status === ORDER_STATUS.DELIVERED)).toBe(true);
      expect(gateway.getSubscriberCount(orderId)).toBe(0);

      // Reconnecting to an already-DELIVERED order sends snapshot and closes immediately
      stream2 = await openSseStream(port, `/api/orders/${orderId}/track`, {
        Authorization: `Bearer ${customer.token}`,
      });
      const snap = await stream2.waitForEvent(TRACKING_EVENTS.ORDER_STATUS);
      expect(snap.data.status).toBe(ORDER_STATUS.DELIVERED);
      await stream2.waitForEnd();
      expect(gateway.getSubscriberCount(orderId)).toBe(0);
    } finally {
      stream1?.close();
      stream2?.close();
      await harness.cleanup();
    }
  });

  test('emits heartbeat frames and survives transient Redis Pub/Sub failure via local fallback', async () => {
    const harness = await createTrackingTestHarness({
      heartbeatIntervalMs: 40,
      failSubscriber: true,
      failPublisher: true,
    });
    let stream = null;
    try {
      const { port, orderId, customer, rider, trackingService } = harness;

      stream = await openSseStream(port, `/api/orders/${orderId}/track`, {
        Authorization: `Bearer ${customer.token}`,
      });
      expect(stream.res.statusCode).toBe(200);
      expect(stream.res.headers['x-accel-buffering']).toBe('no');

      await trackingService.publishRiderLocationForActiveOrders({
        riderId: rider.user.id,
        location: {
          lat: 17.509,
          lng: 78.414,
          heading: 90,
          speed: 24,
          isOnline: true,
          lastSeen: new Date().toISOString(),
        },
      });

      await new Promise((resolve) => setTimeout(resolve, 120));

      expect(stream.raw).toContain(': heartbeat ');
      const locEvents = stream
        .getEvents()
        .filter((e) => e.event === TRACKING_EVENTS.RIDER_LOCATION);
      expect(locEvents.some((e) => e.data.lat === 17.509 && e.data.isOnline === true)).toBe(true);
    } finally {
      stream?.close();
      await harness.cleanup();
    }
  });
});
