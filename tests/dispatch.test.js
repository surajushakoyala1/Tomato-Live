import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { createAuthenticate } from '../src/middleware/auth.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../src/modules/orders/order.constants.js';
import { createOrderService } from '../src/modules/orders/order.service.js';
import {
  DISPATCH_MAX_ATTEMPTS,
  DISPATCH_RADIUS_STEPS_KM,
  OFFER_STATUS,
  OFFER_TTL_MS,
  READY_DISPATCH_RECOVERY_GRACE_MS,
  READY_DISPATCH_RECOVERY_LOCK_KEY,
} from '../src/modules/dispatch/dispatch.constants.js';
import { dispatchOfferSchema } from '../src/modules/dispatch/dispatchOffer.model.js';
import {
  RELEASE_LOCK_LUA,
  createDispatchService,
} from '../src/modules/dispatch/dispatch.service.js';
import {
  UPDATE_LOCATION_IF_NEWER_LUA,
  createRiderLocationService,
} from '../src/modules/riders/riderLocation.service.js';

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

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function createFakeRedis() {
  const geoSets = new Map();
  const sortedSets = new Map();
  const hashes = new Map();
  const strings = new Map();

  const ensureMap = (store, key) => {
    if (!store.has(key)) {
      store.set(key, new Map());
    }
    return store.get(key);
  };

  const client = {
    async geoadd(key, lng, lat, member) {
      ensureMap(geoSets, key).set(member, [String(lng), String(lat)]);
      return 1;
    },
    async geopos(key, member) {
      return [geoSets.get(key)?.get(member) ?? null];
    },
    async geosearch(key, _from, lng, lat, _by, radius, _unit, _asc, _cw, count) {
      const set = geoSets.get(key);
      if (!set) {
        return [];
      }
      const matches = [];
      for (const [member, coords] of set.entries()) {
        const mLng = Number(coords[0]);
        const mLat = Number(coords[1]);
        const dist = haversineKm(Number(lat), Number(lng), mLat, mLng);
        if (dist <= Number(radius)) {
          matches.push([member, dist.toFixed(4), [String(mLng), String(mLat)]]);
        }
      }
      matches.sort((a, b) => Number(a[1]) - Number(b[1]));
      return matches.slice(0, Number(count));
    },
    async zadd(key, score, member) {
      ensureMap(sortedSets, key).set(member, Number(score));
      return 1;
    },
    async zscore(key, member) {
      const val = sortedSets.get(key)?.get(member);
      return val === undefined ? null : String(val);
    },
    async zmscore(key, ...members) {
      const set = sortedSets.get(key);
      return members.map((m) => {
        const val = set?.get(m);
        return val === undefined ? null : String(val);
      });
    },
    async hset(key, fieldOrObj, maybeVal) {
      const hash = ensureMap(hashes, key);
      if (typeof fieldOrObj === 'object' && fieldOrObj !== null) {
        for (const [k, v] of Object.entries(fieldOrObj)) {
          hash.set(k, String(v));
        }
      } else {
        hash.set(fieldOrObj, String(maybeVal));
      }
      return 1;
    },
    async hget(key, field) {
      return hashes.get(key)?.get(field) ?? null;
    },
    async hmget(key, ...fields) {
      const hash = hashes.get(key);
      return fields.map((f) => hash?.get(f) ?? null);
    },
    async hgetall(key) {
      const hash = hashes.get(key);
      return hash ? Object.fromEntries(hash.entries()) : {};
    },
    async del(key) {
      hashes.delete(key);
      strings.delete(key);
      return 1;
    },
    async expire() {
      return 1;
    },
    async get(key) {
      return strings.get(key) ?? null;
    },
    async set(key, value, mode1, _ttl, mode2) {
      if (mode1 === 'PX' && mode2 === 'NX') {
        if (strings.has(key)) {
          return null;
        }
      }
      strings.set(key, value);
      return 'OK';
    },
    async eval(script, _numKeys, ...args) {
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
        const currentLastSeen = sortedSets.get(lastSeenKey)?.get(riderId);
        if (currentLastSeen !== undefined && Number(currentLastSeen) > Number(nowStr)) {
          return 0;
        }
        if (!geoSets.has(locationsKey)) geoSets.set(locationsKey, new Map());
        geoSets.get(locationsKey).set(riderId, [lngStr, latStr]);
        if (!sortedSets.has(lastSeenKey)) sortedSets.set(lastSeenKey, new Map());
        sortedSets.get(lastSeenKey).set(riderId, Number(nowStr));
        ensureMap(hashes, statusKey).set(riderId, onlineStatus);
        strings.set(metaKey, metaJson);
        return 1;
      }
      if (script === RELEASE_LOCK_LUA) {
        const [lockKey, token] = args;
        if (strings.get(lockKey) === token) {
          strings.delete(lockKey);
          return 1;
        }
        return 0;
      }
      throw new Error('Unexpected Lua script');
    },
    pipeline() {
      const ops = [];
      const pipe = {
        geoadd: (...args) => (ops.push(() => client.geoadd(...args)), pipe),
        geopos: (...args) => (ops.push(() => client.geopos(...args)), pipe),
        zadd: (...args) => (ops.push(() => client.zadd(...args)), pipe),
        zscore: (...args) => (ops.push(() => client.zscore(...args)), pipe),
        zmscore: (...args) => (ops.push(() => client.zmscore(...args)), pipe),
        hset: (...args) => (ops.push(() => client.hset(...args)), pipe),
        hget: (...args) => (ops.push(() => client.hget(...args)), pipe),
        hmget: (...args) => (ops.push(() => client.hmget(...args)), pipe),
        hgetall: (...args) => (ops.push(() => client.hgetall(...args)), pipe),
        get: (...args) => (ops.push(() => client.get(...args)), pipe),
        del: (...args) => (ops.push(() => client.del(...args)), pipe),
        expire: (...args) => (ops.push(() => client.expire(...args)), pipe),
        async exec() {
          const out = [];
          for (const op of ops) {
            out.push([null, await op()]);
          }
          return out;
        },
      };
      return pipe;
    },
  };

  return client;
}

function makeQuery(resultFn) {
  let limitVal = null;
  let sortSpec = null;

  const exec = async () => {
    let data = await resultFn();
    if (Array.isArray(data)) {
      if (sortSpec?.expiresAt === 1) {
        data = [...data].sort((a, b) => new Date(a.expiresAt) - new Date(b.expiresAt));
      }
      if (sortSpec?.updatedAt === 1) {
        data = [...data].sort((a, b) => new Date(a.updatedAt) - new Date(b.updatedAt));
      }
      if (limitVal !== null) {
        data = data.slice(0, limitVal);
      }
    }
    return data;
  };

  const query = {
    sort(spec) {
      sortSpec = spec;
      return query;
    },
    limit(n) {
      limitVal = n;
      return query;
    },
    then(resolve, reject) {
      return exec().then(resolve, reject);
    },
    catch(reject) {
      return exec().catch(reject);
    },
  };

  return query;
}

function cloneMapOfObjects(map) {
  const out = new Map();
  for (const [k, v] of map.entries()) {
    out.set(k, structuredClone(v));
  }
  return out;
}

function createDispatchTestHarness() {
  const redis = createFakeRedis();
  let currentNowMs = 1_700_000_000_000;

  const users = new Map();
  const restaurants = new Map();
  const orders = new Map();
  const orderEvents = [];
  const riderProfiles = new Map();
  const offers = new Map();
  const enqueuedDispatchJobs = [];
  const enqueuedExpiryJobs = [];

  // Serialized transaction mutex with full snapshot rollback on failure (matches MongoDB ACID).
  let txChain = Promise.resolve();
  async function runInTransaction(fn) {
    let release;
    const prev = txChain;
    txChain = new Promise((resolve) => {
      release = resolve;
    });
    await prev;

    const snapOrders = cloneMapOfObjects(orders);
    const snapProfiles = cloneMapOfObjects(riderProfiles);
    const snapOffers = cloneMapOfObjects(offers);
    const snapEventsLen = orderEvents.length;

    try {
      return await fn({});
    } catch (err) {
      orders.clear();
      snapOrders.forEach((v, k) => orders.set(k, v));
      riderProfiles.clear();
      snapProfiles.forEach((v, k) => riderProfiles.set(k, v));
      offers.clear();
      snapOffers.forEach((v, k) => offers.set(k, v));
      orderEvents.length = snapEventsLen;
      throw err;
    } finally {
      release();
    }
  }

  function matchesFilter(doc, filter = {}) {
    for (const [key, cond] of Object.entries(filter)) {
      if (key === '$expr') {
        if (cond.$lt?.[0] === '$activeOrders' && cond.$lt?.[1] === '$capacity') {
          if (!(doc.activeOrders < doc.capacity)) {
            return false;
          }
        }
        continue;
      }

      if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
        if ('$in' in cond && !cond.$in.map(String).includes(String(doc[key]))) {
          return false;
        }
        if ('$ne' in cond && doc[key] === cond.$ne) {
          return false;
        }
        if ('$gt' in cond) {
          const left = doc[key] instanceof Date ? doc[key].getTime() : Number(doc[key]);
          const right = cond.$gt instanceof Date ? cond.$gt.getTime() : Number(cond.$gt);
          if (!(left > right)) {
            return false;
          }
        }
        if ('$lte' in cond) {
          const left = doc[key] instanceof Date ? doc[key].getTime() : Number(doc[key]);
          const right = cond.$lte instanceof Date ? cond.$lte.getTime() : Number(cond.$lte);
          if (!(left <= right)) {
            return false;
          }
        }
        continue;
      }

      if (String(doc[key] ?? '') !== String(cond ?? '')) {
        return false;
      }
    }
    return true;
  }

  function checkOfferUniqueIndexes(candidate, ignoreId = null) {
    for (const existing of offers.values()) {
      if (ignoreId && String(existing._id) === String(ignoreId)) {
        continue;
      }
      if (
        String(existing.orderId) === String(candidate.orderId) &&
        String(existing.riderId) === String(candidate.riderId)
      ) {
        const err = new Error('Duplicate offer for (orderId, riderId)');
        err.code = 11000;
        throw err;
      }
      if (
        candidate.status === OFFER_STATUS.ACCEPTED &&
        existing.status === OFFER_STATUS.ACCEPTED &&
        String(existing.orderId) === String(candidate.orderId)
      ) {
        const err = new Error('Duplicate ACCEPTED offer for orderId');
        err.code = 11000;
        throw err;
      }
      if (
        candidate.status === OFFER_STATUS.PENDING &&
        existing.status === OFFER_STATUS.PENDING &&
        String(existing.orderId) === String(candidate.orderId)
      ) {
        const err = new Error('Duplicate PENDING offer for orderId');
        err.code = 11000;
        throw err;
      }
    }
  }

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
    async findById(id) {
      const doc = orders.get(String(id));
      return doc ? structuredClone(doc) : null;
    },
    find(filter) {
      return makeQuery(() =>
        [...orders.values()].filter((o) => matchesFilter(o, filter)).map((o) => structuredClone(o))
      );
    },
    async findOneAndUpdate(filter, update) {
      const doc = orders.get(String(filter._id));
      if (!doc || !matchesFilter(doc, filter)) {
        return null;
      }
      const updated = { ...doc, ...(update.$set ?? {}), updatedAt: new Date(currentNowMs) };
      orders.set(doc.id, updated);
      return structuredClone(updated);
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

  const RiderProfileModel = {
    find(filter) {
      return makeQuery(() =>
        [...riderProfiles.values()].filter((p) => matchesFilter(p, filter)).map((p) => ({ ...p }))
      );
    },
    async findOneAndUpdate(filter, update) {
      for (const profile of riderProfiles.values()) {
        if (matchesFilter(profile, filter)) {
          const updated = { ...profile, ...(update.$set ?? {}) };
          if (update.$inc?.activeOrders) {
            updated.activeOrders += update.$inc.activeOrders;
          }
          riderProfiles.set(String(profile.userId), updated);
          return structuredClone(updated);
        }
      }
      return null;
    },
  };

  const DispatchOfferModel = {
    async findById(id) {
      const doc = offers.get(String(id));
      return doc ? structuredClone(doc) : null;
    },
    async findOne(filter) {
      const doc = [...offers.values()].find((o) => matchesFilter(o, filter));
      return doc ? structuredClone(doc) : null;
    },
    find(filter) {
      return makeQuery(() =>
        [...offers.values()].filter((o) => matchesFilter(o, filter)).map((o) => structuredClone(o))
      );
    },
    async create(docs) {
      const input = Array.isArray(docs) ? docs[0] : docs;
      checkOfferUniqueIndexes(input);
      const id = new mongoose.Types.ObjectId().toString();
      const doc = {
        ...input,
        id,
        _id: id,
        offeredAt: input.offeredAt ? new Date(input.offeredAt) : new Date(currentNowMs),
        expiresAt: new Date(input.expiresAt),
      };
      offers.set(id, doc);
      return Array.isArray(docs) ? [structuredClone(doc)] : structuredClone(doc);
    },
    async findOneAndUpdate(filter, update) {
      for (const doc of offers.values()) {
        if (matchesFilter(doc, filter)) {
          const updated = { ...doc, ...(update.$set ?? {}) };
          checkOfferUniqueIndexes(updated, doc._id);
          offers.set(doc.id, updated);
          return structuredClone(updated);
        }
      }
      return null;
    },
    async updateMany(filter, update) {
      let modifiedCount = 0;
      for (const doc of offers.values()) {
        if (matchesFilter(doc, filter)) {
          offers.set(doc.id, { ...doc, ...(update.$set ?? {}) });
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    },
  };

  const locationService = createRiderLocationService({
    getClient: () => redis,
    now: () => currentNowMs,
  });

  const dispatchService = createDispatchService({
    OrderModel,
    OrderEventModel,
    RestaurantModel,
    RiderProfileModel,
    DispatchOfferModel,
    locationService,
    enqueueDispatch: async (job) => {
      enqueuedDispatchJobs.push(job);
      return job;
    },
    enqueueExpiry: async (job) => {
      enqueuedExpiryJobs.push(job);
      return job;
    },
    riderAssignedPublisher: null,
    getRedis: () => redis,
    runInTransaction,
    notifyRider: async () => {},
    now: () => currentNowMs,
  });

  const orderService = createOrderService({
    OrderModel,
    OrderEventModel,
    RestaurantModel,
    RiderProfileModel,
    DispatchOfferModel,
    dispatchPublisher: async (job) => {
      enqueuedDispatchJobs.push(job);
      return job;
    },
    statusPublisher: null,
    runInTransaction,
  });

  const authenticate = createAuthenticate({ UserModel });
  const app = createApp({
    orderRouterOptions: { service: orderService, authenticate },
    riderRouterOptions: { locationService, dispatchService, authenticate },
  });

  function addRider({
    lat,
    lng,
    capacity = 2,
    activeOrders = 0,
    isOnline = true,
    isAvailable = true,
  }) {
    const id = new mongoose.Types.ObjectId().toString();
    const user = {
      id,
      _id: id,
      name: `Rider ${id.slice(-4)}`,
      email: `${id}@t.test`,
      role: ROLES.RIDER,
    };
    users.set(id, user);
    riderProfiles.set(id, { userId: id, capacity, activeOrders, isAvailable });
    if (isOnline) {
      redis.geoadd('riders:locations', lng, lat, id);
      redis.zadd('riders:last_seen', currentNowMs, id);
      redis.hset('riders:status', id, 'ONLINE');
    } else {
      redis.hset('riders:status', id, 'OFFLINE');
    }
    return { user, token: signAccessToken(user) };
  }

  function addRestaurant({ lat = 17.493, lng = 78.399 } = {}) {
    const ownerId = new mongoose.Types.ObjectId().toString();
    const owner = {
      id: ownerId,
      _id: ownerId,
      name: 'Owner',
      email: `${ownerId}@t.test`,
      role: ROLES.RESTAURANT,
    };
    users.set(ownerId, owner);
    const id = new mongoose.Types.ObjectId().toString();
    const rest = {
      id,
      _id: id,
      ownerId,
      name: 'Dispatch Kitchen',
      isActive: true,
      location: { type: 'Point', coordinates: [lng, lat] },
    };
    restaurants.set(id, rest);
    return { rest, owner, ownerToken: signAccessToken(owner) };
  }

  function addReadyOrder({ restaurantId, lat = 17.493, lng = 78.399 }) {
    const id = new mongoose.Types.ObjectId().toString();
    const order = {
      id,
      _id: id,
      customerId: new mongoose.Types.ObjectId().toString(),
      restaurantId,
      riderId: null,
      items: [],
      total: 350,
      status: ORDER_STATUS.READY,
      paymentStatus: PAYMENT_STATUS.PAID,
      deliveryLocation: { lat, lng },
    };
    orders.set(id, order);
    return order;
  }

  return {
    app,
    redis,
    orders,
    orderEvents,
    riderProfiles,
    offers,
    enqueuedDispatchJobs,
    enqueuedExpiryJobs,
    locationService,
    dispatchService,
    addRider,
    addRestaurant,
    addReadyOrder,
    advanceMs: (delta) => {
      currentNowMs += delta;
    },
    getNow: () => currentNowMs,
  };
}

describe('Phase 6 – Asynchronous Dispatch Engine', () => {
  beforeEach(() => {
    setupTestEnv();
  });

  afterEach(() => {
    resetEnvCache();
  });

  test('DispatchOffer schema enforces required unique partial and compound indexes', () => {
    const indexes = dispatchOfferSchema.indexes();
    expect(indexes).toEqual(
      expect.arrayContaining([
        [{ orderId: 1, riderId: 1 }, expect.objectContaining({ unique: true })],
        [
          { orderId: 1 },
          expect.objectContaining({
            unique: true,
            partialFilterExpression: { status: OFFER_STATUS.ACCEPTED },
          }),
        ],
        [
          { orderId: 1 },
          expect.objectContaining({
            unique: true,
            partialFilterExpression: { status: OFFER_STATUS.PENDING },
          }),
        ],
      ])
    );
  });

  test('enqueues dispatch asynchronously when order transitions to READY', async () => {
    const { app, orders, addRestaurant, enqueuedDispatchJobs } = createDispatchTestHarness();
    const { rest, ownerToken } = addRestaurant();
    const orderId = new mongoose.Types.ObjectId().toString();
    orders.set(orderId, {
      id: orderId,
      _id: orderId,
      customerId: new mongoose.Types.ObjectId().toString(),
      restaurantId: rest.id,
      riderId: null,
      items: [],
      total: 350,
      status: ORDER_STATUS.ACCEPTED,
      paymentStatus: PAYMENT_STATUS.PAID,
      deliveryLocation: { lat: 17.493, lng: 78.399 },
    });

    const res = await request(app)
      .post(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: ORDER_STATUS.READY });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe(ORDER_STATUS.READY);
    expect(enqueuedDispatchJobs).toHaveLength(1);
    expect(enqueuedDispatchJobs[0]).toMatchObject({ orderId, radiusStep: 0, retryAttempt: 0 });
  });

  test('selects nearest eligible online rider with capacity and excludes offline/full riders', async () => {
    const { dispatchService, addRestaurant, addReadyOrder, addRider, enqueuedExpiryJobs } =
      createDispatchTestHarness();
    const { rest } = addRestaurant({ lat: 17.493, lng: 78.399 });
    const order = addReadyOrder({ restaurantId: rest.id });

    // Closest but OFFLINE
    addRider({ lat: 17.4931, lng: 78.3991, isOnline: false });
    // Very close but AT CAPACITY
    addRider({ lat: 17.4932, lng: 78.3992, capacity: 2, activeOrders: 2 });
    // Eligible further rider
    const farEligible = addRider({ lat: 17.505, lng: 78.41 });
    // Nearest eligible rider
    const nearEligible = addRider({ lat: 17.495, lng: 78.401 });

    const result = await dispatchService.dispatchOrder({ orderId: order.id });

    expect(result.status).toBe('offered');
    expect(result.riderId).toBe(nearEligible.user.id);
    expect(result.riderId).not.toBe(farEligible.user.id);
    expect(enqueuedExpiryJobs).toHaveLength(1);
    expect(enqueuedExpiryJobs[0].delayMs).toBe(OFFER_TTL_MS);
  });

  test('GET /api/riders/:id/offers returns exact required contract and POST accept assigns atomically', async () => {
    const { app, dispatchService, addRestaurant, addReadyOrder, addRider, orders, riderProfiles } =
      createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });
    const rider = addRider({ lat: 17.493, lng: 78.399, capacity: 2 });

    const offer = await dispatchService.dispatchOrder({ orderId: order.id });

    const listRes = await request(app)
      .get(`/api/riders/${rider.user.id}/offers`)
      .set('Authorization', `Bearer ${rider.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body).toEqual({
      offers: [{ offer_id: offer.offerId, order_id: order.id }],
    });
    expect(Object.keys(listRes.body.offers[0]).sort()).toEqual(['offer_id', 'order_id']);
    expect(listRes.body.offers[0].expiresAt).toBeUndefined();

    const acceptRes = await request(app)
      .post(`/api/riders/${rider.user.id}/offers/${offer.offerId}/accept`)
      .set('Authorization', `Bearer ${rider.token}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body).toMatchObject({
      offer_id: offer.offerId,
      order_id: order.id,
      rider_id: rider.user.id,
      status: OFFER_STATUS.ACCEPTED,
      order_status: ORDER_STATUS.READY,
      idempotent: false,
    });
    expect(orders.get(order.id).riderId).toBe(rider.user.id);
    expect(orders.get(order.id).status).toBe(ORDER_STATUS.READY);
    expect(riderProfiles.get(rider.user.id).activeOrders).toBe(1);

    // Idempotent duplicate accept
    const replayRes = await request(app)
      .post(`/api/riders/${rider.user.id}/offers/${offer.offerId}/accept`)
      .set('Authorization', `Bearer ${rider.token}`);
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.idempotent).toBe(true);
    expect(riderProfiles.get(rider.user.id).activeOrders).toBe(1);
  });

  test('GET /api/riders/:id/offers returns exact { offers: [] }, blocks other riders, and excludes expired offers', async () => {
    const { app, dispatchService, addRestaurant, addReadyOrder, addRider, advanceMs } =
      createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });
    const riderA = addRider({ lat: 17.493, lng: 78.399, capacity: 2 });
    const riderB = addRider({ lat: 17.496, lng: 78.402, capacity: 2 });

    // Empty offers response matches exact contract.
    const emptyRes = await request(app)
      .get(`/api/riders/${riderA.user.id}/offers`)
      .set('Authorization', `Bearer ${riderA.token}`);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body).toEqual({ offers: [] });
    expect(Object.keys(emptyRes.body)).toEqual(['offers']);

    // Offer created for riderA must never be accessible to riderB.
    await dispatchService.dispatchOrder({ orderId: order.id });
    const forbiddenRes = await request(app)
      .get(`/api/riders/${riderA.user.id}/offers`)
      .set('Authorization', `Bearer ${riderB.token}`);
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.code).toBe('FORBIDDEN');

    // After 30s TTL elapses, expired offer is excluded.
    advanceMs(OFFER_TTL_MS + 1000);
    const expiredRes = await request(app)
      .get(`/api/riders/${riderA.user.id}/offers`)
      .set('Authorization', `Bearer ${riderA.token}`);
    expect(expiredRes.status).toBe(200);
    expect(expiredRes.body).toEqual({ offers: [] });
  });

  test('handles offer rejection by offering the next eligible rider without re-offering the rejecting rider', async () => {
    const { app, dispatchService, addRestaurant, addReadyOrder, addRider, enqueuedDispatchJobs } =
      createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });
    const nearest = addRider({ lat: 17.4931, lng: 78.3991 });
    const second = addRider({ lat: 17.496, lng: 78.402 });

    const firstOffer = await dispatchService.dispatchOrder({ orderId: order.id });
    expect(firstOffer.riderId).toBe(nearest.user.id);

    const rejectRes = await request(app)
      .post(`/api/riders/${nearest.user.id}/offers/${firstOffer.offerId}/reject`)
      .set('Authorization', `Bearer ${nearest.token}`);
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.status).toBe(OFFER_STATUS.REJECTED);
    expect(enqueuedDispatchJobs.some((j) => j.reason === 'offer_rejected')).toBe(true);

    const secondOffer = await dispatchService.dispatchOrder({ orderId: order.id });
    expect(secondOffer.status).toBe('offered');
    expect(secondOffer.riderId).toBe(second.user.id);
  });

  test('expires offer after 30s, rejects late acceptance with 409, and offers next rider', async () => {
    const {
      app,
      dispatchService,
      addRestaurant,
      addReadyOrder,
      addRider,
      orders,
      offers,
      enqueuedDispatchJobs,
      advanceMs,
    } = createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });
    const r1 = addRider({ lat: 17.4931, lng: 78.3991 });
    const r2 = addRider({ lat: 17.495, lng: 78.401 });

    const firstOffer = await dispatchService.dispatchOrder({ orderId: order.id });
    expect(firstOffer.riderId).toBe(r1.user.id);

    // Advance 31 seconds past offer expiry
    advanceMs(OFFER_TTL_MS + 1000);

    // Expiry worker runs
    const expiry = await dispatchService.expireOffer({ offerId: firstOffer.offerId });
    expect(expiry.expired).toBe(true);
    expect(offers.get(firstOffer.offerId).status).toBe(OFFER_STATUS.EXPIRED);
    expect(enqueuedDispatchJobs.some((j) => j.reason === 'offer_expired')).toBe(true);

    // Late acceptance must return 409 OFFER_EXPIRED
    const lateAccept = await request(app)
      .post(`/api/riders/${r1.user.id}/offers/${firstOffer.offerId}/accept`)
      .set('Authorization', `Bearer ${r1.token}`);
    expect(lateAccept.status).toBe(409);
    expect(lateAccept.body.code).toBe('OFFER_EXPIRED');
    expect(orders.get(order.id).riderId).toBeNull();

    // Next dispatch offers r2
    const nextOffer = await dispatchService.dispatchOrder({ orderId: order.id });
    expect(nextOffer.riderId).toBe(r2.user.id);
  });

  test('prevents two riders accepting the same order simultaneously', async () => {
    const {
      dispatchService,
      addRestaurant,
      addReadyOrder,
      addRider,
      offers,
      orders,
      riderProfiles,
    } = createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });
    const r1 = addRider({ lat: 17.493, lng: 78.399 });
    const r2 = addRider({ lat: 17.494, lng: 78.4 });

    // Seed two competing offer IDs directly (worst-case race where both somehow exist)
    const offer1Id = new mongoose.Types.ObjectId().toString();
    const offer2Id = new mongoose.Types.ObjectId().toString();
    const expiresAt = new Date(Date.now() + 60_000);
    // Insert with status trick bypassing pending uniqueness to test acceptance concurrency directly
    offers.set(offer1Id, {
      id: offer1Id,
      _id: offer1Id,
      orderId: order.id,
      riderId: r1.user.id,
      status: OFFER_STATUS.PENDING,
      expiresAt,
    });
    offers.set(offer2Id, {
      id: offer2Id,
      _id: offer2Id,
      orderId: order.id,
      riderId: r2.user.id,
      status: OFFER_STATUS.PENDING,
      expiresAt,
    });

    const results = await Promise.allSettled([
      dispatchService.acceptOffer({ riderId: r1.user.id, offerId: offer1Id }),
      dispatchService.acceptOffer({ riderId: r2.user.id, offerId: offer2Id }),
    ]);

    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');

    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason.statusCode).toBe(409);

    const assignedRiderId = orders.get(order.id).riderId;
    expect(assignedRiderId).toBe(succeeded[0].value.rider_id);
    const totalActive =
      riderProfiles.get(r1.user.id).activeOrders + riderProfiles.get(r2.user.id).activeOrders;
    expect(totalActive).toBe(1);
  });

  test('prevents two orders competing for one remaining rider capacity slot', async () => {
    const { dispatchService, addRestaurant, addReadyOrder, addRider, offers, riderProfiles } =
      createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order1 = addReadyOrder({ restaurantId: rest.id });
    const order2 = addReadyOrder({ restaurantId: rest.id });
    const rider = addRider({ lat: 17.493, lng: 78.399, capacity: 2, activeOrders: 1 });

    const o1 = new mongoose.Types.ObjectId().toString();
    const o2 = new mongoose.Types.ObjectId().toString();
    const expiresAt = new Date(Date.now() + 60_000);
    offers.set(o1, {
      id: o1,
      _id: o1,
      orderId: order1.id,
      riderId: rider.user.id,
      status: OFFER_STATUS.PENDING,
      expiresAt,
    });
    offers.set(o2, {
      id: o2,
      _id: o2,
      orderId: order2.id,
      riderId: rider.user.id,
      status: OFFER_STATUS.PENDING,
      expiresAt,
    });

    const results = await Promise.allSettled([
      dispatchService.acceptOffer({ riderId: rider.user.id, offerId: o1 }),
      dispatchService.acceptOffer({ riderId: rider.user.id, offerId: o2 }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.code).toBe('RIDER_AT_CAPACITY');
    expect(riderProfiles.get(rider.user.id).activeOrders).toBe(2);
  });

  test('multiple workers dispatching the same order simultaneously create only one PENDING offer', async () => {
    const { dispatchService, addRestaurant, addReadyOrder, addRider, offers } =
      createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });
    addRider({ lat: 17.493, lng: 78.399 });
    addRider({ lat: 17.494, lng: 78.4 });

    const results = await Promise.all(
      Array.from({ length: 6 }, () => dispatchService.dispatchOrder({ orderId: order.id }))
    );

    const offered = results.filter((r) => r.status === 'offered');
    expect(offered).toHaveLength(1);
    const orderOffers = [...offers.values()].filter((o) => o.orderId === order.id);
    expect(orderOffers).toHaveLength(1);
  });

  test('expands search radius with controlled backoff when no riders are nearby', async () => {
    const { dispatchService, addRestaurant, addReadyOrder, enqueuedDispatchJobs } =
      createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });

    const res = await dispatchService.dispatchOrder({
      orderId: order.id,
      radiusStep: 0,
      retryAttempt: 0,
    });
    expect(res.status).toBe('retrying');
    expect(res.searchRadiusKm).toBe(DISPATCH_RADIUS_STEPS_KM[0]);
    expect(res.nextRadiusStep).toBe(1);
    expect(res.delayMs).toBeGreaterThan(0);
    expect(enqueuedDispatchJobs).toHaveLength(1);
  });

  test('creates no offer when no eligible rider exists and stops cleanly after max attempts', async () => {
    const { dispatchService, addRestaurant, addReadyOrder, offers, enqueuedDispatchJobs } =
      createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });

    const res = await dispatchService.dispatchOrder({
      orderId: order.id,
      radiusStep: 4,
      retryAttempt: 4,
    });
    expect(res.status).toBe('exhausted');
    expect(offers.size).toBe(0);
    expect(enqueuedDispatchJobs).toHaveLength(0);
  });

  test('recovers unassigned READY order after transient queue enqueue failure and skips ineligible orders', async () => {
    const {
      redis,
      dispatchService,
      addRestaurant,
      addReadyOrder,
      addRider,
      orders,
      offers,
      enqueuedDispatchJobs,
      advanceMs,
      getNow,
    } = createDispatchTestHarness();
    const { rest, owner } = addRestaurant();
    const rider = addRider({ lat: 17.4931, lng: 78.3991 });

    // 1. Order transitions to READY while enqueue transiently throws -> remains READY, riderId null.
    const missedOrder = addReadyOrder({ restaurantId: rest.id });
    missedOrder.status = ORDER_STATUS.ACCEPTED;
    missedOrder.updatedAt = new Date(getNow());
    orders.set(missedOrder.id, missedOrder);

    const failingOrderService = createOrderService({
      OrderModel: {
        async findById(id) {
          const doc = orders.get(String(id));
          return doc ? structuredClone(doc) : null;
        },
        async findOneAndUpdate(filter, update) {
          const doc = orders.get(String(filter._id));
          if (!doc || (filter.status && doc.status !== filter.status)) return null;
          const updated = { ...doc, ...(update.$set ?? {}), updatedAt: new Date(getNow()) };
          orders.set(doc.id, updated);
          return structuredClone(updated);
        },
      },
      OrderEventModel: { async create() {} },
      RestaurantModel: {
        async findById() {
          return rest;
        },
      },
      DispatchOfferModel: { async updateMany() {} },
      RiderProfileModel: { async findOneAndUpdate() {} },
      dispatchPublisher: async () => {
        throw new Error('Redis temporarily unavailable');
      },
      statusPublisher: null,
      runInTransaction: async (fn) => fn(null),
    });

    const readyRes = await failingOrderService.updateOrderStatus({
      orderId: missedOrder.id,
      nextStatus: ORDER_STATUS.READY,
      user: owner,
    });
    expect(readyRes.status).toBe(ORDER_STATUS.READY);
    expect(enqueuedDispatchJobs).toHaveLength(0);

    // 2. Fresh order within grace period is NOT recovered prematurely.
    const tooRecent = await dispatchService.sweepUnassignedReadyOrders();
    expect(tooRecent.recoveredCount).toBe(0);

    // 3. Create ineligible orders past grace period: pending offer, accepted offer, assigned, exhausted.
    const pendingOrder = addReadyOrder({ restaurantId: rest.id });
    pendingOrder.updatedAt = new Date(getNow());
    orders.set(pendingOrder.id, pendingOrder);
    const assignedOrder = addReadyOrder({ restaurantId: rest.id });
    assignedOrder.riderId = rider.user.id;
    assignedOrder.updatedAt = new Date(getNow());
    orders.set(assignedOrder.id, assignedOrder);

    const exhaustedOrder = addReadyOrder({ restaurantId: rest.id });
    exhaustedOrder.updatedAt = new Date(getNow());
    orders.set(exhaustedOrder.id, exhaustedOrder);
    for (let i = 0; i < DISPATCH_MAX_ATTEMPTS; i += 1) {
      const id = new mongoose.Types.ObjectId().toString();
      offers.set(id, {
        _id: id,
        id,
        orderId: exhaustedOrder.id,
        riderId: new mongoose.Types.ObjectId().toString(),
        status: OFFER_STATUS.REJECTED,
        offeredAt: new Date(getNow()),
        expiresAt: new Date(getNow()),
      });
    }

    const pendingOfferId = new mongoose.Types.ObjectId().toString();
    offers.set(pendingOfferId, {
      _id: pendingOfferId,
      id: pendingOfferId,
      orderId: pendingOrder.id,
      riderId: rider.user.id,
      status: OFFER_STATUS.PENDING,
      offeredAt: new Date(getNow()),
      expiresAt: new Date(getNow() + OFFER_TTL_MS),
    });

    // Advance past grace period and run recovery sweep.
    advanceMs(READY_DISPATCH_RECOVERY_GRACE_MS + 1000);
    const recovery = await dispatchService.sweepUnassignedReadyOrders();
    expect(recovery.skipped).toBe(false);
    expect(recovery.recoveredOrderIds).toEqual([missedOrder.id]);
    expect(enqueuedDispatchJobs).toHaveLength(1);
    expect(enqueuedDispatchJobs[0]).toMatchObject({
      orderId: missedOrder.id,
      reason: 'ready_recovery',
      radiusStep: 0,
      retryAttempt: 0,
    });
    expect(enqueuedDispatchJobs[0].jobIdSuffix).toMatch(/^rec-\d+$/);

    // 4. Verify deterministic jobIdSuffix matches across concurrent recovery checks (deduped by BullMQ).
    const recovery2 = await dispatchService.sweepUnassignedReadyOrders();
    expect(recovery2.recoveredOrderIds).toEqual([missedOrder.id]);
    expect(enqueuedDispatchJobs[1].jobIdSuffix).toBe(enqueuedDispatchJobs[0].jobIdSuffix);

    // 5. Concurrent worker lock prevents overlapping recovery sweeps.
    await redis.set(READY_DISPATCH_RECOVERY_LOCK_KEY, 'other-worker', 'PX', 5000, 'NX');
    const skipped = await dispatchService.sweepUnassignedReadyOrders();
    expect(skipped).toEqual({
      skipped: true,
      reason: 'lock_held',
      checkedCount: 0,
      recoveredCount: 0,
      recoveredOrderIds: [],
    });
  });

  test('recovers READY order whose prior offer expired/rejected if follow-up enqueue was missed', async () => {
    const {
      dispatchService,
      addRestaurant,
      addReadyOrder,
      orders,
      offers,
      enqueuedDispatchJobs,
      advanceMs,
      getNow,
    } = createDispatchTestHarness();
    const { rest } = addRestaurant();
    const order = addReadyOrder({ restaurantId: rest.id });
    order.updatedAt = new Date(getNow());
    orders.set(order.id, order);

    const expiredOfferId = new mongoose.Types.ObjectId().toString();
    offers.set(expiredOfferId, {
      _id: expiredOfferId,
      id: expiredOfferId,
      orderId: order.id,
      riderId: new mongoose.Types.ObjectId().toString(),
      status: OFFER_STATUS.EXPIRED,
      offeredAt: new Date(getNow()),
      expiresAt: new Date(getNow()),
    });

    advanceMs(READY_DISPATCH_RECOVERY_GRACE_MS + 1000);
    const recovery = await dispatchService.sweepUnassignedReadyOrders();
    expect(recovery.recoveredOrderIds).toEqual([order.id]);
    expect(enqueuedDispatchJobs[0]).toMatchObject({
      orderId: order.id,
      radiusStep: 1,
      retryAttempt: 1,
      reason: 'ready_recovery',
    });
  });

  test('scale & concurrency test: 100 riders and 300 orders preserve all assignment invariants', async () => {
    const {
      dispatchService,
      addRestaurant,
      addReadyOrder,
      addRider,
      orders,
      offers,
      riderProfiles,
    } = createDispatchTestHarness();
    const { rest } = addRestaurant({ lat: 17.493, lng: 78.399 });

    // Create 100 riders, each with capacity 2 (total system capacity = 200 concurrent orders)
    for (let i = 0; i < 100; i += 1) {
      const latOffset = ((i % 10) - 5) * 0.002;
      const lngOffset = (Math.floor(i / 10) - 5) * 0.002;
      addRider({
        lat: 17.493 + latOffset,
        lng: 78.399 + lngOffset,
        capacity: 2,
        activeOrders: 0,
      });
    }

    // Create 300 READY orders (exceeding total fleet capacity of 200 to stress capacity limits!)
    const createdOrders = Array.from({ length: 300 }, (_, i) =>
      addReadyOrder({
        restaurantId: rest.id,
        lat: 17.493 + (i % 5) * 0.001,
        lng: 78.399 + (Math.floor(i / 5) % 5) * 0.001,
      })
    );

    // Concurrently dispatch all 300 orders in waves and accept issued offers concurrently
    const waveSize = 50;
    for (let i = 0; i < createdOrders.length; i += waveSize) {
      const slice = createdOrders.slice(i, i + waveSize);
      const dispatchResults = await Promise.all(
        slice.map((o) => dispatchService.dispatchOrder({ orderId: o.id }))
      );

      const offered = dispatchResults.filter((r) => r.status === 'offered');
      await Promise.allSettled(
        offered.map((o) => dispatchService.acceptOffer({ riderId: o.riderId, offerId: o.offerId }))
      );
    }

    // Verify ALL invariants globally across 100 riders & 300 orders:
    // 1. No rider ever exceeds capacity.
    let totalActiveOrders = 0;
    for (const profile of riderProfiles.values()) {
      expect(profile.activeOrders).toBeGreaterThanOrEqual(0);
      expect(profile.activeOrders).toBeLessThanOrEqual(profile.capacity);
      totalActiveOrders += profile.activeOrders;
    }

    // 2. Total assigned orders equals sum of rider activeOrders, and <= 200 capacity.
    const assignedOrders = [...orders.values()].filter((o) => o.riderId !== null);
    expect(assignedOrders.length).toBe(totalActiveOrders);
    expect(assignedOrders.length).toBeLessThanOrEqual(200);
    expect(assignedOrders.length).toBeGreaterThan(0);

    // 3. No order has more than ONE ACCEPTED offer.
    const acceptedByOrder = new Map();
    for (const offer of offers.values()) {
      if (offer.status === OFFER_STATUS.ACCEPTED) {
        acceptedByOrder.set(offer.orderId, (acceptedByOrder.get(offer.orderId) ?? 0) + 1);
      }
    }
    for (const count of acceptedByOrder.values()) {
      expect(count).toBe(1);
    }

    // 4. Every accepted offer matches the assigned rider on its order.
    for (const offer of offers.values()) {
      if (offer.status === OFFER_STATUS.ACCEPTED) {
        expect(orders.get(offer.orderId).riderId).toBe(offer.riderId);
      }
    }
  });
});
