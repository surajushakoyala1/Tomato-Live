import { performance } from 'node:perf_hooks';
import mongoose from 'mongoose';
import { createMetricsCollector } from '../src/utils/metrics.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../src/modules/orders/order.constants.js';
import { OFFER_STATUS, OFFER_TTL_MS } from '../src/modules/dispatch/dispatch.constants.js';
import {
  RELEASE_LOCK_LUA,
  createDispatchService,
} from '../src/modules/dispatch/dispatch.service.js';
import {
  UPDATE_LOCATION_IF_NEWER_LUA,
  createRiderLocationService,
} from '../src/modules/riders/riderLocation.service.js';

function parseArgs(argv) {
  const opts = {
    riders: 100,
    orders: 200,
    workers: 4,
    capacity: 2,
    rejectRate: 0.1,
    expiryRate: 0.05,
    gpsIntervalMs: 5000,
    durationSeconds: 120,
    centerLat: 17.493,
    centerLng: 78.399,
  };

  for (const arg of argv.slice(2)) {
    const [rawKey, rawVal] = arg.replace(/^--/, '').split('=');
    const val = Number(rawVal);
    if (!Number.isFinite(val)) {
      continue;
    }
    if (rawKey === 'riders') opts.riders = Math.max(1, Math.floor(val));
    if (rawKey === 'orders') opts.orders = Math.max(1, Math.floor(val));
    if (rawKey === 'workers') opts.workers = Math.max(1, Math.floor(val));
    if (rawKey === 'capacity') opts.capacity = Math.max(1, Math.floor(val));
    if (rawKey === 'reject-rate') opts.rejectRate = Math.min(0.5, Math.max(0, val));
    if (rawKey === 'expiry-rate') opts.expiryRate = Math.min(0.5, Math.max(0, val));
    if (rawKey === 'gps-interval-ms') opts.gpsIntervalMs = Math.max(100, Math.floor(val));
    if (rawKey === 'duration') opts.durationSeconds = Math.max(10, Math.floor(val));
  }

  return opts;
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

function createInMemoryRedis() {
  const geoSets = new Map();
  const sortedSets = new Map();
  const hashes = new Map();
  const strings = new Map();

  const ensure = (store, key) => {
    if (!store.has(key)) store.set(key, new Map());
    return store.get(key);
  };

  const client = {
    async geoadd(key, lng, lat, member) {
      ensure(geoSets, key).set(member, [String(lng), String(lat)]);
      return 1;
    },
    async geopos(key, member) {
      return [geoSets.get(key)?.get(member) ?? null];
    },
    async geosearch(key, _from, lng, lat, _by, radius, _unit, _asc, _cw, count) {
      const set = geoSets.get(key);
      if (!set) return [];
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
      ensure(sortedSets, key).set(member, Number(score));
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
    async hset(key, fieldOrObj, val) {
      const hash = ensure(hashes, key);
      if (typeof fieldOrObj === 'object' && fieldOrObj !== null) {
        for (const [k, v] of Object.entries(fieldOrObj)) hash.set(k, String(v));
      } else {
        hash.set(fieldOrObj, String(val));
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
      if (mode1 === 'PX' && mode2 === 'NX' && strings.has(key)) return null;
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
        ensure(geoSets, locationsKey).set(riderId, [lngStr, latStr]);
        ensure(sortedSets, lastSeenKey).set(riderId, Number(nowStr));
        ensure(hashes, statusKey).set(riderId, onlineStatus);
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
      return 0;
    },
    pipeline() {
      const ops = [];
      const pipe = {
        geoadd: (...a) => (ops.push(() => client.geoadd(...a)), pipe),
        geopos: (...a) => (ops.push(() => client.geopos(...a)), pipe),
        zadd: (...a) => (ops.push(() => client.zadd(...a)), pipe),
        zscore: (...a) => (ops.push(() => client.zscore(...a)), pipe),
        zmscore: (...a) => (ops.push(() => client.zmscore(...a)), pipe),
        hset: (...a) => (ops.push(() => client.hset(...a)), pipe),
        hget: (...a) => (ops.push(() => client.hget(...a)), pipe),
        hmget: (...a) => (ops.push(() => client.hmget(...a)), pipe),
        hgetall: (...a) => (ops.push(() => client.hgetall(...a)), pipe),
        get: (...a) => (ops.push(() => client.get(...a)), pipe),
        del: (...a) => (ops.push(() => client.del(...a)), pipe),
        expire: (...a) => (ops.push(() => client.expire(...a)), pipe),
        async exec() {
          const out = [];
          for (const op of ops) out.push([null, await op()]);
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
      if (limitVal !== null) data = data.slice(0, limitVal);
    }
    return data;
  };
  const q = {
    sort: (s) => ((sortSpec = s), q),
    limit: (n) => ((limitVal = n), q),
    then: (res, rej) => exec().then(res, rej),
    catch: (rej) => exec().catch(rej),
  };
  return q;
}

function cloneMap(map) {
  const out = new Map();
  for (const [k, v] of map.entries()) out.set(k, structuredClone(v));
  return out;
}

async function runSimulation(opts) {
  const wallStart = performance.now();
  const simMetrics = createMetricsCollector({ maxSamples: 10000 });
  const redis = createInMemoryRedis();

  let simNowMs = 1_700_000_000_000;
  const restaurants = new Map();
  const orders = new Map();
  const riderProfiles = new Map();
  const offers = new Map();
  const orderEvents = [];
  const dispatchQueue = [];

  // Deterministic pseudo-random generator for reproducible runs.
  let seed = 42;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  let txChain = Promise.resolve();
  async function runInTransaction(fn) {
    let release;
    const prev = txChain;
    txChain = new Promise((r) => (release = r));
    await prev;
    const snapOrders = cloneMap(orders);
    const snapProfiles = cloneMap(riderProfiles);
    const snapOffers = cloneMap(offers);
    const snapEvLen = orderEvents.length;
    try {
      return await fn({});
    } catch (err) {
      orders.clear();
      snapOrders.forEach((v, k) => orders.set(k, v));
      riderProfiles.clear();
      snapProfiles.forEach((v, k) => riderProfiles.set(k, v));
      offers.clear();
      snapOffers.forEach((v, k) => offers.set(k, v));
      orderEvents.length = snapEvLen;
      throw err;
    } finally {
      release();
    }
  }

  function matchesFilter(doc, filter = {}) {
    for (const [key, cond] of Object.entries(filter)) {
      if (key === '$expr' && cond.$lt?.[0] === '$activeOrders' && cond.$lt?.[1] === '$capacity') {
        if (!(doc.activeOrders < doc.capacity)) return false;
        continue;
      }
      if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
        if ('$in' in cond && !cond.$in.map(String).includes(String(doc[key]))) return false;
        if ('$ne' in cond && doc[key] === cond.$ne) return false;
        if ('$gt' in cond) {
          const l = doc[key] instanceof Date ? doc[key].getTime() : Number(doc[key]);
          const r = cond.$gt instanceof Date ? cond.$gt.getTime() : Number(cond.$gt);
          if (!(l > r)) return false;
        }
        if ('$lte' in cond) {
          const l = doc[key] instanceof Date ? doc[key].getTime() : Number(doc[key]);
          const r = cond.$lte instanceof Date ? cond.$lte.getTime() : Number(cond.$lte);
          if (!(l <= r)) return false;
        }
        continue;
      }
      if (String(doc[key] ?? '') !== String(cond ?? '')) return false;
    }
    return true;
  }

  function checkOfferUniqueIndexes(candidate, ignoreId = null) {
    for (const existing of offers.values()) {
      if (ignoreId && String(existing._id) === String(ignoreId)) continue;
      if (
        String(existing.orderId) === String(candidate.orderId) &&
        String(existing.riderId) === String(candidate.riderId)
      ) {
        const e = new Error('dup orderId+riderId');
        e.code = 11000;
        throw e;
      }
      if (
        candidate.status === OFFER_STATUS.ACCEPTED &&
        existing.status === OFFER_STATUS.ACCEPTED &&
        String(existing.orderId) === String(candidate.orderId)
      ) {
        const e = new Error('dup ACCEPTED');
        e.code = 11000;
        throw e;
      }
      if (
        candidate.status === OFFER_STATUS.PENDING &&
        existing.status === OFFER_STATUS.PENDING &&
        String(existing.orderId) === String(candidate.orderId)
      ) {
        const e = new Error('dup PENDING');
        e.code = 11000;
        throw e;
      }
    }
  }

  const locationService = createRiderLocationService({
    getClient: () => redis,
    now: () => simNowMs,
  });

  const dispatchService = createDispatchService({
    OrderModel: {
      async findById(id) {
        const doc = orders.get(String(id));
        return doc ? structuredClone(doc) : null;
      },
      async findOneAndUpdate(filter, update) {
        const doc = orders.get(String(filter._id));
        if (!doc || !matchesFilter(doc, filter)) return null;
        const updated = { ...doc, ...(update.$set ?? {}) };
        orders.set(doc.id, updated);
        return structuredClone(updated);
      },
    },
    OrderEventModel: {
      async create(docs) {
        const input = Array.isArray(docs) ? docs[0] : docs;
        orderEvents.push(input);
        return [input];
      },
    },
    RestaurantModel: {
      async findById(id) {
        return restaurants.get(String(id)) ?? null;
      },
    },
    RiderProfileModel: {
      find: (filter) =>
        makeQuery(() =>
          [...riderProfiles.values()].filter((p) => matchesFilter(p, filter)).map((p) => ({ ...p }))
        ),
      async findOneAndUpdate(filter, update) {
        for (const p of riderProfiles.values()) {
          if (matchesFilter(p, filter)) {
            const u = { ...p, ...(update.$set ?? {}) };
            if (update.$inc?.activeOrders) u.activeOrders += update.$inc.activeOrders;
            riderProfiles.set(String(p.userId), u);
            return structuredClone(u);
          }
        }
        return null;
      },
    },
    DispatchOfferModel: {
      async findById(id) {
        const doc = offers.get(String(id));
        return doc ? structuredClone(doc) : null;
      },
      async findOne(filter) {
        const doc = [...offers.values()].find((o) => matchesFilter(o, filter));
        return doc ? structuredClone(doc) : null;
      },
      find: (filter) =>
        makeQuery(() =>
          [...offers.values()]
            .filter((o) => matchesFilter(o, filter))
            .map((o) => structuredClone(o))
        ),
      async create(docs) {
        const input = Array.isArray(docs) ? docs[0] : docs;
        checkOfferUniqueIndexes(input);
        const id = new mongoose.Types.ObjectId().toString();
        const doc = { ...input, id, _id: id, expiresAt: new Date(input.expiresAt) };
        offers.set(id, doc);
        return [structuredClone(doc)];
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
        let count = 0;
        for (const doc of offers.values()) {
          if (matchesFilter(doc, filter)) {
            offers.set(doc.id, { ...doc, ...(update.$set ?? {}) });
            count += 1;
          }
        }
        return { modifiedCount: count };
      },
    },
    locationService,
    enqueueDispatch: async (job) => {
      dispatchQueue.push({ ...job, availableAt: simNowMs + (job.delayMs ?? 0) });
      return job;
    },
    enqueueExpiry: async () => {},
    riderAssignedPublisher: null,
    getRedis: () => redis,
    runInTransaction,
    notifyRider: async () => {},
    now: () => simNowMs,
  });

  // Seed restaurants
  const restList = Array.from({ length: 10 }, (_, i) => {
    const id = new mongoose.Types.ObjectId().toString();
    const rest = {
      id,
      _id: id,
      location: {
        type: 'Point',
        coordinates: [opts.centerLng + (i - 5) * 0.002, opts.centerLat + (i % 3) * 0.002],
      },
    };
    restaurants.set(id, rest);
    return rest;
  });

  // Seed moving riders
  const riders = [];
  for (let i = 0; i < opts.riders; i += 1) {
    const id = new mongoose.Types.ObjectId().toString();
    const rider = {
      id,
      lat: opts.centerLat + ((i % 10) - 5) * 0.002,
      lng: opts.centerLng + (Math.floor(i / 10) - 5) * 0.002,
      capacity: opts.capacity,
    };
    riders.push(rider);
    riderProfiles.set(id, {
      userId: id,
      capacity: opts.capacity,
      activeOrders: 0,
      isAvailable: true,
    });
    await locationService.updateLocation({
      riderId: id,
      lat: rider.lat,
      lng: rider.lng,
      speed: 22,
    });
  }

  // Seed orders staggered over simulated window
  for (let i = 0; i < opts.orders; i += 1) {
    const id = new mongoose.Types.ObjectId().toString();
    const rest = restList[i % restList.length];
    const order = {
      id,
      _id: id,
      customerId: new mongoose.Types.ObjectId().toString(),
      restaurantId: rest.id,
      riderId: null,
      total: 250 + (i % 5) * 50,
      status: ORDER_STATUS.ACCEPTED,
      paymentStatus: PAYMENT_STATUS.PAID,
      deliveryLocation: {
        lat: opts.centerLat + (nextRand() - 0.5) * 0.02,
        lng: opts.centerLng + (nextRand() - 0.5) * 0.02,
      },
      readyAtMs: simNowMs + Math.floor((i / opts.orders) * opts.durationSeconds * 1000),
      deliverAtMs: null,
    };
    orders.set(id, order);
  }

  let gpsPings = 0;
  let offersCreated = 0;
  let offersAccepted = 0;
  let offersRejected = 0;
  let offersExpired = 0;
  let failedJobs = 0;
  let doubleAssignmentErrors = 0;
  let capacityRejectionsBlocked = 0;
  let capacityViolationsObserved = 0;
  let maxRiderLoadObserved = 0;
  let deliveredCount = 0;

  const endMs = simNowMs + opts.durationSeconds * 1000 + 120_000;
  const tickMs = opts.gpsIntervalMs;

  while (simNowMs <= endMs) {
    // 1. Move riders and ingest GPS updates every 5 seconds.
    for (const rider of riders) {
      rider.lat += (nextRand() - 0.5) * 0.0006;
      rider.lng += (nextRand() - 0.5) * 0.0006;
      await locationService.updateLocation({
        riderId: rider.id,
        lat: rider.lat,
        lng: rider.lng,
        speed: 20 + Math.floor(nextRand() * 15),
        nowMs: simNowMs,
      });
      gpsPings += 1;
    }

    // 2. Complete deliveries whose simulated trip duration elapsed (releasing rider capacity!).
    for (const order of orders.values()) {
      if (
        order.status === ORDER_STATUS.PICKED_UP &&
        order.deliverAtMs &&
        simNowMs >= order.deliverAtMs
      ) {
        order.status = ORDER_STATUS.DELIVERED;
        deliveredCount += 1;
        if (order.riderId) {
          const prof = riderProfiles.get(String(order.riderId));
          if (prof && prof.activeOrders > 0) {
            prof.activeOrders -= 1;
          }
        }
      }
    }

    // 3. Trigger READY transitions directly against the authoritative orders map.
    for (const order of orders.values()) {
      if (order.status === ORDER_STATUS.ACCEPTED && simNowMs >= order.readyAtMs) {
        order.status = ORDER_STATUS.READY;
        dispatchQueue.push({
          orderId: order.id,
          radiusStep: 0,
          retryAttempt: 0,
          availableAt: simNowMs,
        });
      }
    }

    // 4. Process due dispatch jobs concurrently across multiple simulated workers.
    const dueJobs = [];
    for (let i = dispatchQueue.length - 1; i >= 0; i -= 1) {
      if (dispatchQueue[i].availableAt <= simNowMs) {
        dueJobs.push(dispatchQueue.splice(i, 1)[0]);
      }
    }

    const activeOffers = [];
    for (let i = 0; i < dueJobs.length; i += opts.workers) {
      const batch = dueJobs.slice(i, i + opts.workers);
      const results = await Promise.all(
        batch.map(async (job) => {
          const t0 = performance.now();
          try {
            const res = await dispatchService.dispatchOrder({
              orderId: job.orderId,
              radiusStep: job.radiusStep,
              retryAttempt: job.retryAttempt,
              nowMs: simNowMs,
            });
            simMetrics.recordLatency('dispatch', performance.now() - t0);
            return res;
          } catch {
            failedJobs += 1;
            return { status: 'failed' };
          }
        })
      );

      for (const res of results) {
        if (res.status === 'offered') {
          offersCreated += 1;
          activeOffers.push(res);
        }
      }
    }

    // 5. Simulate rider responses: accept / reject / ignore (expire).
    await Promise.all(
      activeOffers.map(async (offer) => {
        const roll = nextRand();
        if (roll < opts.rejectRate) {
          try {
            await dispatchService.rejectOffer({
              riderId: offer.riderId,
              offerId: offer.offerId,
              nowMs: simNowMs,
            });
            offersRejected += 1;
          } catch {
            failedJobs += 1;
          }
        } else if (roll < opts.rejectRate + opts.expiryRate) {
          // Rider stays silent; offer expires on expiry sweep after 30s.
        } else {
          try {
            await dispatchService.acceptOffer({
              riderId: offer.riderId,
              offerId: offer.offerId,
              nowMs: simNowMs,
            });
            offersAccepted += 1;
            const order = orders.get(offer.orderId);
            if (order) {
              order.status = ORDER_STATUS.PICKED_UP;
              order.deliverAtMs = simNowMs + 25_000;
            }
          } catch (err) {
            if (err?.code === 'ORDER_ALREADY_ASSIGNED') doubleAssignmentErrors += 1;
            else if (err?.code === 'RIDER_AT_CAPACITY') {
              capacityRejectionsBlocked += 1;
              // Cancel unfillable offer & re-enqueue so the order dispatches to another rider
              const stuckOffer = offers.get(offer.offerId);
              if (stuckOffer && stuckOffer.status === OFFER_STATUS.PENDING) {
                stuckOffer.status = OFFER_STATUS.CANCELLED;
                dispatchQueue.push({
                  orderId: offer.orderId,
                  radiusStep: 0,
                  retryAttempt: 0,
                  availableAt: simNowMs,
                });
              }
            } else failedJobs += 1;
          }
        }
      })
    );

    // 6. Run expiry sweep for silent offers older than 30s.
    const expired = await dispatchService.sweepExpiredOffers({ nowMs: simNowMs });
    offersExpired += expired.expiredCount;

    // 7. Track live invariants every tick.
    for (const prof of riderProfiles.values()) {
      if (prof.activeOrders > maxRiderLoadObserved) maxRiderLoadObserved = prof.activeOrders;
      if (prof.activeOrders > prof.capacity) capacityViolationsObserved += 1;
    }

    if (deliveredCount >= opts.orders && dispatchQueue.length === 0) {
      break;
    }

    simNowMs += tickMs;
  }

  // Final global invariant verification.
  const acceptedCountByOrder = new Map();
  for (const offer of offers.values()) {
    if (offer.status === OFFER_STATUS.ACCEPTED) {
      acceptedCountByOrder.set(offer.orderId, (acceptedCountByOrder.get(offer.orderId) ?? 0) + 1);
    }
  }
  const doubleAssignments = [...acceptedCountByOrder.values()].filter((c) => c > 1).length;
  const finalCapacityViolations = [...riderProfiles.values()].filter(
    (p) => p.activeOrders > p.capacity
  ).length;
  const assignedOrders = [...orders.values()].filter((o) => o.riderId !== null).length;

  const report = {
    config: {
      riders: opts.riders,
      orders: opts.orders,
      workers: opts.workers,
      riderCapacity: opts.capacity,
      gpsIntervalMs: opts.gpsIntervalMs,
      rejectRate: opts.rejectRate,
      expiryRate: opts.expiryRate,
      simulatedDurationSeconds: opts.durationSeconds,
    },
    wallDurationMs: Math.round(performance.now() - wallStart),
    gpsPingsIngested: gpsPings,
    offersCreated,
    offersAccepted,
    offersRejected,
    offersExpired,
    ordersAssigned: assignedOrders,
    ordersDelivered: deliveredCount,
    assignmentSuccessRate: `${((assignedOrders / opts.orders) * 100).toFixed(2)}%`,
    failedJobs,
    doubleAssignments,
    doubleAssignmentAttemptsBlocked: doubleAssignmentErrors,
    capacityRejectionsBlocked,
    capacityViolations: finalCapacityViolations + capacityViolationsObserved,
    maxRiderLoadObserved,
    dispatchLatencyMs: simMetrics.getLatencyStats('dispatch'),
    offerTtlMs: OFFER_TTL_MS,
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

  if (doubleAssignments > 0 || finalCapacityViolations > 0) {
    process.exit(1);
  }
}

runSimulation(parseArgs(process.argv)).catch((err) => {
  process.stderr.write(`Simulation failed: ${err.message}\n`);
  process.exit(1);
});
