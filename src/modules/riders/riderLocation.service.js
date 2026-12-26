import crypto from 'node:crypto';
import { getRedisClient } from '../../config/redis.js';
import {
  REDIS_KEYS,
  RIDER_META_TTL_SECONDS,
  RIDER_OFFLINE_THRESHOLD_MS,
  RIDER_STATUS,
  OFFLINE_SWEEP_LOCK_TTL_MS,
  getRiderMetaKey,
} from './rider.constants.js';

/**
 * Atomically updates rider GEO, last_seen, ONLINE status, and metadata JSON with TTL
 * ONLY when nowMs is greater than or equal to the currently stored last_seen score.
 *
 * Replaces the previous 6-command pipeline (GEOADD, ZADD, HSET, DEL, HSET, EXPIRE)
 * with 1 atomic Lua round-trip executing 5 Redis commands (1 ZSCORE guard + 4 writes),
 * preventing concurrent out-of-order GPS pings from overwriting newer timestamps.
 */
const UPDATE_LOCATION_IF_NEWER_LUA = `
local currentLastSeen = redis.call('ZSCORE', KEYS[2], ARGV[4])
if currentLastSeen and tonumber(currentLastSeen) > tonumber(ARGV[3]) then
  return 0
end
redis.call('GEOADD', KEYS[1], ARGV[1], ARGV[2], ARGV[4])
redis.call('ZADD', KEYS[2], ARGV[3], ARGV[4])
redis.call('HSET', KEYS[3], ARGV[4], ARGV[5])
redis.call('SET', KEYS[4], ARGV[6], 'EX', ARGV[7])
return 1
`;

/**
 * Atomically marks a rider OFFLINE only if their last_seen score is still <= cutoffMs.
 * Prevents a fresh GPS ping arriving mid-sweep from being erroneously overwritten.
 */
const MARK_OFFLINE_IF_STALE_LUA = `
local lastSeen = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not lastSeen then
  return 0
end
if tonumber(lastSeen) <= tonumber(ARGV[2]) then
  redis.call('HSET', KEYS[2], ARGV[1], ARGV[3])
  redis.call('ZREM', KEYS[3], ARGV[1])
  redis.call('ZREM', KEYS[1], ARGV[1])
  return 1
end
return 0
`;

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

function parseFiniteNumber(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function parseMetaValue(raw) {
  if (!raw) {
    return null;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object' && Object.keys(raw).length > 0) {
    return raw;
  }
  return null;
}

function isWrongTypeError(err) {
  return Boolean(err && String(err.message ?? '').includes('WRONGTYPE'));
}

export function createRiderLocationService({
  getClient = getRedisClient,
  offlineThresholdMs = RIDER_OFFLINE_THRESHOLD_MS,
  metaTtlSeconds = RIDER_META_TTL_SECONDS,
  now = () => Date.now(),
} = {}) {
  async function updateLocation({ riderId, lat, lng, heading, speed, nowMs = now() }) {
    const client = getClient();
    const metaKey = getRiderMetaKey(riderId);
    const updatedAt = new Date(nowMs).toISOString();

    const metaPayload = {
      lat,
      lng,
      updatedAt,
      ...(heading !== undefined ? { heading } : {}),
      ...(speed !== undefined ? { speed } : {}),
    };

    // Redis GEOADD strictly takes (longitude, latitude, member).
    const applied = await client.eval(
      UPDATE_LOCATION_IF_NEWER_LUA,
      4,
      REDIS_KEYS.RIDER_LOCATIONS,
      REDIS_KEYS.RIDER_LAST_SEEN,
      REDIS_KEYS.RIDER_STATUS,
      metaKey,
      String(lng),
      String(lat),
      String(nowMs),
      String(riderId),
      RIDER_STATUS.ONLINE,
      JSON.stringify(metaPayload),
      String(metaTtlSeconds)
    );

    if (Number(applied) === 0) {
      // Stale out-of-order GPS ping rejected — return the latest stored state without overwriting it.
      const current = await getRiderLocation(riderId, { nowMs });
      if (current) {
        return {
          riderId: current.riderId,
          lat: current.lat,
          lng: current.lng,
          ...(current.heading !== null ? { heading: current.heading } : {}),
          ...(current.speed !== null ? { speed: current.speed } : {}),
          status: current.status,
          isOnline: current.isOnline,
          lastSeen: current.lastSeen,
        };
      }
    }

    return {
      riderId,
      lat,
      lng,
      ...(heading !== undefined ? { heading } : {}),
      ...(speed !== undefined ? { speed } : {}),
      status: RIDER_STATUS.ONLINE,
      isOnline: true,
      lastSeen: updatedAt,
    };
  }

  async function getRiderLocation(riderId, { nowMs = now() } = {}) {
    const client = getClient();
    const metaKey = getRiderMetaKey(riderId);

    const pipeline = client.pipeline();
    pipeline.geopos(REDIS_KEYS.RIDER_LOCATIONS, riderId);
    pipeline.zscore(REDIS_KEYS.RIDER_LAST_SEEN, riderId);
    pipeline.hget(REDIS_KEYS.RIDER_STATUS, riderId);
    pipeline.get(metaKey);

    const results = await pipeline.exec();
    const [
      [geoErr, geoPosList],
      [lastSeenErr, lastSeenRaw],
      [statusErr, storedStatus],
      [metaErr, metaRaw],
    ] = results;

    if (geoErr) throw geoErr;
    if (lastSeenErr) throw lastSeenErr;
    if (statusErr) throw statusErr;

    let meta = null;
    if (metaErr) {
      if (isWrongTypeError(metaErr) && typeof client.hgetall === 'function') {
        // Seamless backwards compatibility for legacy Hash metadata created before JSON SET migration.
        meta = parseMetaValue(await client.hgetall(metaKey));
      } else {
        throw metaErr;
      }
    } else {
      meta = parseMetaValue(metaRaw);
    }

    const geoPos = Array.isArray(geoPosList) ? geoPosList[0] : null;
    const hasMeta = Boolean(meta && Object.keys(meta).length > 0);

    if (!geoPos && !hasMeta && !storedStatus) {
      return null;
    }

    const lng = geoPos ? parseFiniteNumber(geoPos[0]) : parseFiniteNumber(meta?.lng);
    const lat = geoPos ? parseFiniteNumber(geoPos[1]) : parseFiniteNumber(meta?.lat);
    const lastSeenMs = parseFiniteNumber(lastSeenRaw);
    const ageMs = lastSeenMs !== null ? Math.max(0, nowMs - lastSeenMs) : null;
    const isFresh = lastSeenMs !== null && ageMs <= offlineThresholdMs;
    const isOnline = storedStatus === RIDER_STATUS.ONLINE && isFresh;

    return {
      riderId,
      lat,
      lng,
      heading: parseFiniteNumber(meta?.heading),
      speed: parseFiniteNumber(meta?.speed),
      status: isOnline ? RIDER_STATUS.ONLINE : RIDER_STATUS.OFFLINE,
      isOnline,
      lastSeen:
        lastSeenMs !== null ? new Date(lastSeenMs).toISOString() : (meta?.updatedAt ?? null),
      ageMs,
    };
  }

  async function getRiderStatus(riderId, { nowMs = now() } = {}) {
    const location = await getRiderLocation(riderId, { nowMs });
    return location ? location.status : RIDER_STATUS.OFFLINE;
  }

  /**
   * Finds nearby ONLINE riders within radiusKm whose last_seen is strictly within offlineThresholdMs.
   * Safe for dispatch even before the periodic offline sweep ticks.
   */
  async function getNearbyOnlineRiders({ lat, lng, radiusKm = 5, count = 20, nowMs = now() }) {
    const client = getClient();
    const rawResults = await client.geosearch(
      REDIS_KEYS.RIDER_LOCATIONS,
      'FROMLONLAT',
      lng,
      lat,
      'BYRADIUS',
      radiusKm,
      'km',
      'ASC',
      'COUNT',
      count,
      'WITHDIST',
      'WITHCOORD'
    );

    if (!Array.isArray(rawResults) || rawResults.length === 0) {
      return [];
    }

    const candidates = rawResults.map(([riderId, distanceStr, coords]) => ({
      riderId,
      distanceKm: parseFiniteNumber(distanceStr),
      lng: parseFiniteNumber(coords?.[0]),
      lat: parseFiniteNumber(coords?.[1]),
    }));

    const riderIds = candidates.map((c) => c.riderId);

    const pipeline = client.pipeline();
    pipeline.hmget(REDIS_KEYS.RIDER_STATUS, ...riderIds);
    pipeline.zmscore(REDIS_KEYS.RIDER_LAST_SEEN, ...riderIds);
    const metaResults = await pipeline.exec();
    const failed = metaResults?.find(([err]) => err);
    if (failed) {
      throw failed[0];
    }

    const [[, statuses], [, lastSeenList]] = metaResults;

    return candidates
      .map((candidate, index) => {
        const status = statuses?.[index];
        const lastSeenMs = parseFiniteNumber(lastSeenList?.[index]);
        const isFresh = lastSeenMs !== null && nowMs - lastSeenMs <= offlineThresholdMs;

        if (status !== RIDER_STATUS.ONLINE || !isFresh) {
          return null;
        }

        return {
          ...candidate,
          status: RIDER_STATUS.ONLINE,
          lastSeen: new Date(lastSeenMs).toISOString(),
        };
      })
      .filter(Boolean);
  }

  /**
   * Distributed-lock guarded sweep that atomically marks inactive riders OFFLINE
   * and removes them from the active GEO and last_seen sorted sets.
   */
  async function markInactiveRidersOffline({
    nowMs = now(),
    lockTtlMs = OFFLINE_SWEEP_LOCK_TTL_MS,
  } = {}) {
    const client = getClient();
    const lockToken = crypto.randomUUID();
    const acquired = await client.set(
      REDIS_KEYS.OFFLINE_SWEEP_LOCK,
      lockToken,
      'PX',
      lockTtlMs,
      'NX'
    );

    if (acquired !== 'OK') {
      return {
        skipped: true,
        reason: 'lock_held',
        markedOffline: [],
        checkedCount: 0,
      };
    }

    try {
      const cutoffMs = nowMs - offlineThresholdMs;
      const staleRiderIds = await client.zrangebyscore(
        REDIS_KEYS.RIDER_LAST_SEEN,
        '-inf',
        cutoffMs
      );

      const markedOffline = [];
      for (const riderId of staleRiderIds) {
        const changed = await client.eval(
          MARK_OFFLINE_IF_STALE_LUA,
          3,
          REDIS_KEYS.RIDER_LAST_SEEN,
          REDIS_KEYS.RIDER_STATUS,
          REDIS_KEYS.RIDER_LOCATIONS,
          riderId,
          String(cutoffMs),
          RIDER_STATUS.OFFLINE
        );

        if (Number(changed) === 1) {
          markedOffline.push(riderId);
        }
      }

      return {
        skipped: false,
        cutoffMs,
        checkedCount: staleRiderIds.length,
        markedOffline,
      };
    } finally {
      await client
        .eval(RELEASE_LOCK_LUA, 1, REDIS_KEYS.OFFLINE_SWEEP_LOCK, lockToken)
        .catch(() => {});
    }
  }

  return {
    updateLocation,
    getRiderLocation,
    getRiderStatus,
    getNearbyOnlineRiders,
    markInactiveRidersOffline,
  };
}

export const riderLocationService = createRiderLocationService();
export { MARK_OFFLINE_IF_STALE_LUA, RELEASE_LOCK_LUA, UPDATE_LOCATION_IF_NEWER_LUA };
