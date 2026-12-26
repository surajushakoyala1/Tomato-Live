import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { resetEnvCache } from '../src/config/env.js';
import { ROLES } from '../src/modules/auth/auth.constants.js';
import { createAuthenticate } from '../src/middleware/auth.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import {
  REDIS_KEYS,
  RIDER_OFFLINE_THRESHOLD_MS,
  RIDER_STATUS,
  getRiderMetaKey,
} from '../src/modules/riders/rider.constants.js';
import {
  MARK_OFFLINE_IF_STALE_LUA,
  RELEASE_LOCK_LUA,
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
  const ttls = new Map();
  const commands = [];

  const ensureMap = (store, key) => {
    if (!store.has(key)) {
      store.set(key, new Map());
    }
    return store.get(key);
  };

  const client = {
    _geoSets: geoSets,
    _sortedSets: sortedSets,
    _hashes: hashes,
    _strings: strings,
    _ttls: ttls,
    _commands: commands,

    async geoadd(key, lng, lat, member) {
      commands.push(['geoadd', key, lng, lat, member]);
      ensureMap(geoSets, key).set(member, [String(lng), String(lat)]);
      return 1;
    },
    async geopos(key, member) {
      const val = geoSets.get(key)?.get(member) ?? null;
      return [val];
    },
    async geosearch(key, _from, lng, lat, _by, radius, _unit, _asc, _countWord, count) {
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
      commands.push(['zadd', key, score, member]);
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
    async zrangebyscore(key, min, max) {
      const set = sortedSets.get(key);
      if (!set) {
        return [];
      }
      const minVal = min === '-inf' ? -Infinity : Number(min);
      const maxVal = max === '+inf' ? Infinity : Number(max);
      return [...set.entries()]
        .filter(([, score]) => score >= minVal && score <= maxVal)
        .sort((a, b) => a[1] - b[1])
        .map(([member]) => member);
    },
    async zrem(key, member) {
      const deletedGeo = geoSets.get(key)?.delete(member) ? 1 : 0;
      const deletedSorted = sortedSets.get(key)?.delete(member) ? 1 : 0;
      return deletedGeo || deletedSorted;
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
      if (!hash) {
        return {};
      }
      return Object.fromEntries(hash.entries());
    },
    async del(key) {
      hashes.delete(key);
      strings.delete(key);
      geoSets.delete(key);
      sortedSets.delete(key);
      ttls.delete(key);
      return 1;
    },
    async expire(key, seconds) {
      ttls.set(key, Number(seconds));
      return 1;
    },
    async get(key) {
      if (hashes.has(key)) {
        const err = new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
        throw err;
      }
      return strings.get(key) ?? null;
    },
    async set(key, value, mode1, ttl, mode2) {
      if (mode1 === 'PX' && mode2 === 'NX') {
        if (strings.has(key)) {
          return null;
        }
        strings.set(key, value);
        return 'OK';
      }
      hashes.delete(key);
      strings.set(key, value);
      if (mode1 === 'EX' && ttl !== undefined) {
        ttls.set(key, Number(ttl));
      }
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
          ttlStr,
        ] = args;
        const currentLastSeen = sortedSets.get(lastSeenKey)?.get(riderId);
        if (currentLastSeen !== undefined && Number(currentLastSeen) > Number(nowStr)) {
          return 0;
        }
        commands.push(['geoadd', locationsKey, Number(lngStr), Number(latStr), riderId]);
        commands.push(['zadd', lastSeenKey, Number(nowStr), riderId]);
        commands.push(['hset', statusKey, riderId, onlineStatus]);
        commands.push(['set', metaKey, metaJson, 'EX', Number(ttlStr)]);
        ensureMap(geoSets, locationsKey).set(riderId, [lngStr, latStr]);
        ensureMap(sortedSets, lastSeenKey).set(riderId, Number(nowStr));
        ensureMap(hashes, statusKey).set(riderId, onlineStatus);
        hashes.delete(metaKey);
        strings.set(metaKey, metaJson);
        ttls.set(metaKey, Number(ttlStr));
        return 1;
      }
      if (script === MARK_OFFLINE_IF_STALE_LUA) {
        const [lastSeenKey, statusKey, locationsKey, riderId, cutoffStr, offlineStatus] = args;
        const lastSeen = sortedSets.get(lastSeenKey)?.get(riderId);
        if (lastSeen === undefined) {
          return 0;
        }
        if (Number(lastSeen) <= Number(cutoffStr)) {
          ensureMap(hashes, statusKey).set(riderId, offlineStatus);
          geoSets.get(locationsKey)?.delete(riderId);
          sortedSets.get(lastSeenKey)?.delete(riderId);
          return 1;
        }
        return 0;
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
            try {
              out.push([null, await op()]);
            } catch (err) {
              out.push([err, null]);
            }
          }
          return out;
        },
      };
      return pipe;
    },
  };

  return client;
}

function createHarness() {
  const redis = createFakeRedis();
  let currentNowMs = 1_700_000_000_000;
  const users = new Map();

  function addUser(name, role) {
    const id = new mongoose.Types.ObjectId().toString();
    const user = { id, _id: id, name, email: `${name}@test.com`, role };
    users.set(id, user);
    return { user, token: signAccessToken(user) };
  }

  const rider1 = addUser('rider1', ROLES.RIDER);
  const rider2 = addUser('rider2', ROLES.RIDER);
  const customer = addUser('customer', ROLES.CUSTOMER);

  const locationService = createRiderLocationService({
    getClient: () => redis,
    now: () => currentNowMs,
  });

  const authenticate = createAuthenticate({
    UserModel: {
      async findById(id) {
        return users.get(String(id)) ?? null;
      },
    },
  });

  const app = createApp({
    riderRouterOptions: { locationService, authenticate, onLocationUpdated: null },
  });

  return {
    app,
    redis,
    locationService,
    rider1,
    rider2,
    customer,
    setNow: (ms) => {
      currentNowMs = ms;
    },
    advanceMs: (delta) => {
      currentNowMs += delta;
    },
    getNow: () => currentNowMs,
  };
}

describe('Phase 5 – Rider Location Management', () => {
  beforeEach(() => {
    setupTestEnv();
  });

  afterEach(() => {
    resetEnvCache();
  });

  test('accepts valid GPS update, executes GEOADD (lng, lat order), stores metadata & sets ONLINE', async () => {
    const { app, redis, rider1, locationService } = createHarness();

    const res = await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({
        lat: 17.493,
        lng: 78.399,
        heading: 120,
        speed: 25,
      });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      riderId: rider1.user.id,
      lat: 17.493,
      lng: 78.399,
      heading: 120,
      speed: 25,
      status: RIDER_STATUS.ONLINE,
      isOnline: true,
    });
    expect(res.body.lastSeen).toBeDefined();

    // Confirm Redis GEOADD was called with (longitude, latitude, riderId)
    const geoaddCall = redis._commands.find(([cmd]) => cmd === 'geoadd');
    expect(geoaddCall).toEqual([
      'geoadd',
      REDIS_KEYS.RIDER_LOCATIONS,
      78.399,
      17.493,
      rider1.user.id,
    ]);
    expect(redis._ttls.get(getRiderMetaKey(rider1.user.id))).toBe(3600);

    const retrieved = await locationService.getRiderLocation(rider1.user.id);
    expect(retrieved).toMatchObject({
      riderId: rider1.user.id,
      lat: 17.493,
      lng: 78.399,
      heading: 120,
      speed: 25,
      status: RIDER_STATUS.ONLINE,
      isOnline: true,
    });
  });

  test('rejects invalid coordinates, heading, and speed with 400', async () => {
    const { app, rider1 } = createHarness();

    const badLat = await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({ lat: 95, lng: 78.399 });
    expect(badLat.status).toBe(400);
    expect(badLat.body.code).toBe('VALIDATION_ERROR');

    const badLng = await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({ lat: 17.493, lng: -181 });
    expect(badLng.status).toBe(400);

    const badSpeed = await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({ lat: 17.493, lng: 78.399, speed: -5 });
    expect(badSpeed.status).toBe(400);

    const badHeading = await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({ lat: 17.493, lng: 78.399, heading: 400 });
    expect(badHeading.status).toBe(400);
  });

  test('blocks unauthenticated requests, non-riders, and riders updating another rider location', async () => {
    const { app, rider1, rider2, customer } = createHarness();

    const unauth = await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .send({ lat: 17.493, lng: 78.399 });
    expect(unauth.status).toBe(401);
    expect(unauth.body.code).toBe('UNAUTHORIZED');

    const asCustomer = await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ lat: 17.493, lng: 78.399 });
    expect(asCustomer.status).toBe(403);
    expect(asCustomer.body.code).toBe('FORBIDDEN');

    const otherRider = await request(app)
      .post(`/api/riders/${rider2.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({ lat: 17.493, lng: 78.399 });
    expect(otherRider.status).toBe(403);
    expect(otherRider.body.code).toBe('FORBIDDEN');
  });

  test('replaces previous location and advances last-seen timestamp on subsequent updates', async () => {
    const { app, redis, rider1, locationService, advanceMs, getNow } = createHarness();

    const t1 = getNow();
    await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({ lat: 17.493, lng: 78.399, heading: 90, speed: 20 });

    const seen1 = Number(await redis.zscore(REDIS_KEYS.RIDER_LAST_SEEN, rider1.user.id));
    expect(seen1).toBe(t1);

    advanceMs(15_000);
    const t2 = getNow();

    await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({ lat: 17.501, lng: 78.412, heading: 270 });

    const seen2 = Number(await redis.zscore(REDIS_KEYS.RIDER_LAST_SEEN, rider1.user.id));
    expect(seen2).toBe(t2);
    expect(seen2).toBeGreaterThan(seen1);

    const updated = await locationService.getRiderLocation(rider1.user.id);
    expect(updated).toMatchObject({
      lat: 17.501,
      lng: 78.412,
      heading: 270,
      speed: null, // old speed cleared cleanly when replaced
      status: RIDER_STATUS.ONLINE,
    });
  });

  test('detects inactive riders after 60s silence, marks OFFLINE, and excludes from nearby dispatch', async () => {
    const { app, redis, rider1, rider2, locationService, advanceMs } = createHarness();

    // Both riders ping at t=0
    await request(app)
      .post(`/api/riders/${rider1.user.id}/location`)
      .set('Authorization', `Bearer ${rider1.token}`)
      .send({ lat: 17.493, lng: 78.399 });
    await request(app)
      .post(`/api/riders/${rider2.user.id}/location`)
      .set('Authorization', `Bearer ${rider2.token}`)
      .send({ lat: 17.494, lng: 78.4 });

    // Advance 45s: only rider2 pings again
    advanceMs(45_000);
    await request(app)
      .post(`/api/riders/${rider2.user.id}/location`)
      .set('Authorization', `Bearer ${rider2.token}`)
      .send({ lat: 17.4945, lng: 78.4005 });

    // Advance another 20s (rider1 silent 65s > 60s, rider2 silent 20s <= 60s)
    advanceMs(20_000);

    // Even BEFORE the background sweep runs, rider1 MUST be excluded from nearby online riders!
    const beforeSweepNearby = await locationService.getNearbyOnlineRiders({
      lat: 17.493,
      lng: 78.399,
      radiusKm: 5,
    });
    expect(beforeSweepNearby.map((r) => r.riderId)).toEqual([rider2.user.id]);

    // Now run the background offline sweep
    const sweep = await locationService.markInactiveRidersOffline();
    expect(sweep.skipped).toBe(false);
    expect(sweep.markedOffline).toEqual([rider1.user.id]);

    // rider1 marked OFFLINE and removed from active GEO and last_seen sets
    expect(await redis.hget(REDIS_KEYS.RIDER_STATUS, rider1.user.id)).toBe(RIDER_STATUS.OFFLINE);
    expect(await redis.zscore(REDIS_KEYS.RIDER_LAST_SEEN, rider1.user.id)).toBeNull();
    const [geoAfter] = await redis.geopos(REDIS_KEYS.RIDER_LOCATIONS, rider1.user.id);
    expect(geoAfter).toBeNull();

    // rider2 remains ONLINE
    expect(await locationService.getRiderStatus(rider2.user.id)).toBe(RIDER_STATUS.ONLINE);
    expect(await locationService.getRiderStatus(rider1.user.id)).toBe(RIDER_STATUS.OFFLINE);

    // Last known metadata for rider1 is still retrievable with OFFLINE status
    const offlineProfile = await locationService.getRiderLocation(rider1.user.id);
    expect(offlineProfile.status).toBe(RIDER_STATUS.OFFLINE);
    expect(offlineProfile.isOnline).toBe(false);
    expect(offlineProfile.lat).toBe(17.493);

    // Nearby dispatch list still contains only rider2
    const afterSweepNearby = await locationService.getNearbyOnlineRiders({
      lat: 17.493,
      lng: 78.399,
      radiusKm: 5,
    });
    expect(afterSweepNearby.map((r) => r.riderId)).toEqual([rider2.user.id]);
  });

  test('skips offline sweep when another worker instance holds the distributed lock', async () => {
    const { redis, locationService, rider1 } = createHarness();

    await locationService.updateLocation({ riderId: rider1.user.id, lat: 17.493, lng: 78.399 });
    await redis.set(REDIS_KEYS.OFFLINE_SWEEP_LOCK, 'other-worker-token', 'PX', 5000, 'NX');

    const result = await locationService.markInactiveRidersOffline({
      nowMs: Date.now() + RIDER_OFFLINE_THRESHOLD_MS + 10_000,
    });

    expect(result.skipped).toBe(true);
    expect(result.reason).toBe('lock_held');
    expect(result.markedOffline).toEqual([]);
  });

  test('does not mark rider offline if a fresh GPS ping arrives before Lua atomic check', async () => {
    const { redis, locationService, rider1, getNow } = createHarness();
    const t0 = getNow();

    await locationService.updateLocation({
      riderId: rider1.user.id,
      lat: 17.493,
      lng: 78.399,
      nowMs: t0,
    });

    // Simulate race: rider1 pings freshly right as sweep evaluates Lua script
    const cutoffMs = t0 + 10_000;
    const originalEval = redis.eval.bind(redis);
    redis.eval = async (script, numKeys, ...args) => {
      if (script === MARK_OFFLINE_IF_STALE_LUA) {
        await redis.zadd(REDIS_KEYS.RIDER_LAST_SEEN, cutoffMs + 5000, rider1.user.id);
      }
      return originalEval(script, numKeys, ...args);
    };

    const sweep = await locationService.markInactiveRidersOffline({
      nowMs: cutoffMs + RIDER_OFFLINE_THRESHOLD_MS,
    });

    expect(sweep.markedOffline).toEqual([]);
    expect(await redis.hget(REDIS_KEYS.RIDER_STATUS, rider1.user.id)).toBe(RIDER_STATUS.ONLINE);
  });

  test('ignores out-of-order concurrent GPS update with an older timestamp and preserves newer state', async () => {
    const { redis, locationService, rider1, getNow } = createHarness();
    const tNewer = getNow() + 10_000;
    const tOlder = getNow() + 5_000;

    // Concurrent out-of-order arrival: newer ping commits first, older ping arrives second.
    const [resNew, resOld] = await Promise.all([
      locationService.updateLocation({
        riderId: rider1.user.id,
        lat: 17.505,
        lng: 78.415,
        heading: 180,
        speed: 30,
        nowMs: tNewer,
      }),
      locationService.updateLocation({
        riderId: rider1.user.id,
        lat: 17.49,
        lng: 78.39,
        heading: 45,
        speed: 10,
        nowMs: tOlder,
      }),
    ]);

    expect(resNew.lat).toBe(17.505);
    // Stale ping returns the preserved newer state rather than overwriting it.
    expect(resOld.lat).toBe(17.505);
    expect(resOld.lng).toBe(78.415);

    expect(Number(await redis.zscore(REDIS_KEYS.RIDER_LAST_SEEN, rider1.user.id))).toBe(tNewer);
    const stored = await locationService.getRiderLocation(rider1.user.id, { nowMs: tNewer });
    expect(stored).toMatchObject({
      lat: 17.505,
      lng: 78.415,
      heading: 180,
      speed: 30,
      status: RIDER_STATUS.ONLINE,
      isOnline: true,
    });
  });

  test('reads legacy Hash rider metadata seamlessly during rolling deployment', async () => {
    const { redis, locationService, rider1, getNow } = createHarness();
    const t0 = getNow();
    const metaKey = getRiderMetaKey(rider1.user.id);

    await redis.geoadd(REDIS_KEYS.RIDER_LOCATIONS, 78.399, 17.493, rider1.user.id);
    await redis.zadd(REDIS_KEYS.RIDER_LAST_SEEN, t0, rider1.user.id);
    await redis.hset(REDIS_KEYS.RIDER_STATUS, rider1.user.id, RIDER_STATUS.ONLINE);
    await redis.hset(metaKey, {
      lat: '17.493',
      lng: '78.399',
      heading: '120',
      speed: '22',
      updatedAt: new Date(t0).toISOString(),
    });

    const retrieved = await locationService.getRiderLocation(rider1.user.id, { nowMs: t0 });
    expect(retrieved).toMatchObject({
      lat: 17.493,
      lng: 78.399,
      heading: 120,
      speed: 22,
      status: RIDER_STATUS.ONLINE,
    });
  });
});
