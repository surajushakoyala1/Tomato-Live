import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { getRedisClient } from '../../config/redis.js';
import { logger } from '../../config/logger.js';
import { ApiError } from '../../utils/ApiError.js';
import { Order } from '../orders/order.model.js';
import { OrderEvent } from '../orders/orderEvent.model.js';
import { ORDER_STATUS } from '../orders/order.constants.js';
import { Restaurant } from '../restaurants/restaurant.model.js';
import { RiderProfile } from '../riders/riderProfile.model.js';
import { riderLocationService as defaultRiderLocationService } from '../riders/riderLocation.service.js';
import {
  enqueueDispatchJob as defaultEnqueueDispatchJob,
  enqueueOfferExpiryJob as defaultEnqueueOfferExpiryJob,
} from '../../queues/dispatch.queue.js';
import { trackingService as defaultTrackingService } from '../tracking/tracking.service.js';
import {
  DISPATCH_GEO_CANDIDATE_LIMIT,
  DISPATCH_LOCK_TTL_MS,
  DISPATCH_MAX_ATTEMPTS,
  DISPATCH_RADIUS_STEPS_KM,
  DISPATCH_RETRY_BACKOFF_MS,
  OFFER_STATUS,
  OFFER_TTL_MS,
  READY_DISPATCH_RECOVERY_BATCH_LIMIT,
  READY_DISPATCH_RECOVERY_BUCKET_MS,
  READY_DISPATCH_RECOVERY_GRACE_MS,
  READY_DISPATCH_RECOVERY_LOCK_KEY,
  READY_DISPATCH_RECOVERY_LOCK_TTL_MS,
  getDispatchOrderLockKey,
} from './dispatch.constants.js';
import { DispatchOffer } from './dispatchOffer.model.js';

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

function isDuplicateOrConflictError(err) {
  if (!err) {
    return false;
  }
  if (err.code === 11000 || err.code === 112) {
    return true;
  }
  if (typeof err.hasErrorLabel === 'function' && err.hasErrorLabel('TransientTransactionError')) {
    return true;
  }
  return false;
}

function getSearchCenter(order, restaurant) {
  const coords = restaurant?.location?.coordinates;
  if (Array.isArray(coords) && coords.length === 2) {
    return { lng: coords[0], lat: coords[1] };
  }
  return {
    lat: order.deliveryLocation.lat,
    lng: order.deliveryLocation.lng,
  };
}

async function defaultRunInTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function createDispatchService({
  OrderModel = Order,
  OrderEventModel = OrderEvent,
  RestaurantModel = Restaurant,
  RiderProfileModel = RiderProfile,
  DispatchOfferModel = DispatchOffer,
  locationService = defaultRiderLocationService,
  enqueueDispatch = defaultEnqueueDispatchJob,
  enqueueExpiry = defaultEnqueueOfferExpiryJob,
  riderAssignedPublisher = (payload) => defaultTrackingService.publishRiderAssigned(payload),
  getRedis = getRedisClient,
  runInTransaction = defaultRunInTransaction,
  notifyRider = async (offer) => {
    logger.info(
      {
        offerId: String(offer.id ?? offer._id),
        orderId: String(offer.orderId),
        riderId: String(offer.riderId),
        distanceKm: offer.distanceKm,
        expiresAt: offer.expiresAt,
      },
      'Dispatched rider offer notification'
    );
  },
  offerTtlMs = OFFER_TTL_MS,
  radiusStepsKm = DISPATCH_RADIUS_STEPS_KM,
  retryBackoffMs = DISPATCH_RETRY_BACKOFF_MS,
  maxAttempts = DISPATCH_MAX_ATTEMPTS,
  lockTtlMs = DISPATCH_LOCK_TTL_MS,
  now = () => Date.now(),
} = {}) {
  async function acquireOrderLock(orderId) {
    const client = getRedis();
    const lockKey = getDispatchOrderLockKey(orderId);
    const token = crypto.randomUUID();
    const result = await client.set(lockKey, token, 'PX', lockTtlMs, 'NX');
    if (result !== 'OK') {
      return null;
    }
    return { client, lockKey, token };
  }

  async function releaseOrderLock(lock) {
    if (!lock) {
      return;
    }
    await lock.client.eval(RELEASE_LOCK_LUA, 1, lock.lockKey, lock.token).catch(() => {});
  }

  async function dispatchOrder({ orderId, radiusStep = 0, retryAttempt = 0, nowMs = now() }) {
    const lock = await acquireOrderLock(orderId);
    if (!lock) {
      return { status: 'skipped_locked', orderId: String(orderId) };
    }

    try {
      const order = await OrderModel.findById(orderId);
      if (!order || order.status !== ORDER_STATUS.READY || order.riderId) {
        return {
          status: 'skipped_not_eligible',
          orderId: String(orderId),
          orderStatus: order?.status ?? null,
          riderId: order?.riderId ? String(order.riderId) : null,
        };
      }

      const existingPending = await DispatchOfferModel.findOne({
        orderId: order._id ?? order.id,
        status: OFFER_STATUS.PENDING,
      });
      if (existingPending && new Date(existingPending.expiresAt).getTime() > nowMs) {
        return {
          status: 'skipped_offer_pending',
          orderId: String(orderId),
          offerId: String(existingPending.id ?? existingPending._id),
        };
      }

      const restaurant = await RestaurantModel.findById(order.restaurantId);
      const center = getSearchCenter(order, restaurant);
      const clampedRadiusStep = Math.min(Math.max(0, radiusStep), radiusStepsKm.length - 1);
      const searchRadiusKm = radiusStepsKm[clampedRadiusStep];

      // Step 1: Retrieve nearby ONLINE riders (already excludes silent >60s & OFFLINE riders).
      const nearbyRiders = await locationService.getNearbyOnlineRiders({
        lat: center.lat,
        lng: center.lng,
        radiusKm: searchRadiusKm,
        count: DISPATCH_GEO_CANDIDATE_LIMIT,
        nowMs,
      });

      // Step 2: Exclude riders already offered this order.
      const previousOffers = await DispatchOfferModel.find({
        orderId: order._id ?? order.id,
      });
      const alreadyOfferedIds = new Set(previousOffers.map((o) => String(o.riderId)));
      const unofferedCandidates = nearbyRiders.filter(
        (candidate) => !alreadyOfferedIds.has(String(candidate.riderId))
      );

      // Step 3: Filter by durable capacity invariant (activeOrders < capacity and isAvailable).
      let eligible = [];
      if (unofferedCandidates.length > 0) {
        const candidateIds = unofferedCandidates.map((c) => c.riderId);
        const profiles = await RiderProfileModel.find({
          userId: { $in: candidateIds },
        });
        const profileByUserId = new Map(profiles.map((p) => [String(p.userId), p]));

        eligible = unofferedCandidates
          .filter((candidate) => {
            const profile = profileByUserId.get(String(candidate.riderId));
            if (!profile) {
              return false;
            }
            return profile.isAvailable !== false && profile.activeOrders < profile.capacity;
          })
          .sort((a, b) => {
            if (a.distanceKm !== b.distanceKm) {
              return a.distanceKm - b.distanceKm;
            }
            return String(a.riderId).localeCompare(String(b.riderId));
          });
      }

      // Step 4: No eligible riders -> retry with controlled backoff & expanded radius.
      if (eligible.length === 0) {
        const nextRetryAttempt = retryAttempt + 1;
        if (nextRetryAttempt >= maxAttempts) {
          logger.warn(
            { orderId: String(orderId), radiusStep: clampedRadiusStep, retryAttempt },
            'Dispatch exhausted all retry attempts with no eligible riders'
          );
          return {
            status: 'exhausted',
            orderId: String(orderId),
            searchRadiusKm,
            retryAttempt,
          };
        }

        const nextRadiusStep = Math.min(clampedRadiusStep + 1, radiusStepsKm.length - 1);
        const delayMs = retryBackoffMs[Math.min(retryAttempt, retryBackoffMs.length - 1)];

        await enqueueDispatch({
          orderId: String(orderId),
          radiusStep: nextRadiusStep,
          retryAttempt: nextRetryAttempt,
          delayMs,
          reason: 'no_eligible_riders_retry',
          jobIdSuffix: String(nowMs),
        });

        return {
          status: 'retrying',
          orderId: String(orderId),
          searchRadiusKm,
          nextRadiusStep,
          nextRetryAttempt,
          delayMs,
        };
      }

      // Step 5: Pick the nearest eligible rider and create a 30-second PENDING offer transactionally.
      const chosen = eligible[0];
      const expiresAt = new Date(nowMs + offerTtlMs);
      const attemptNumber = previousOffers.length + 1;

      let createdOffer;
      try {
        createdOffer = await runInTransaction(async (session) => {
          const sessionOpts = session ? { session } : {};
          const freshOrder = await OrderModel.findById(order._id ?? order.id, null, sessionOpts);
          if (!freshOrder || freshOrder.status !== ORDER_STATUS.READY || freshOrder.riderId) {
            return null;
          }

          const [offer] = await DispatchOfferModel.create(
            [
              {
                orderId: freshOrder._id ?? freshOrder.id,
                riderId: chosen.riderId,
                status: OFFER_STATUS.PENDING,
                distanceKm: chosen.distanceKm ?? 0,
                attempt: attemptNumber,
                searchRadiusKm,
                offeredAt: new Date(nowMs),
                expiresAt,
              },
            ],
            sessionOpts
          );

          return offer;
        });
      } catch (err) {
        if (isDuplicateOrConflictError(err)) {
          return {
            status: 'skipped_offer_conflict',
            orderId: String(orderId),
          };
        }
        throw err;
      }

      if (!createdOffer) {
        return {
          status: 'skipped_not_eligible',
          orderId: String(orderId),
        };
      }

      const offerId = String(createdOffer.id ?? createdOffer._id);

      await notifyRider(createdOffer);
      await enqueueExpiry({
        offerId,
        orderId: String(orderId),
        delayMs: offerTtlMs,
      });

      return {
        status: 'offered',
        offerId,
        orderId: String(orderId),
        riderId: String(chosen.riderId),
        distanceKm: chosen.distanceKm ?? 0,
        searchRadiusKm,
        attempt: attemptNumber,
        expiresAt: expiresAt.toISOString(),
      };
    } finally {
      await releaseOrderLock(lock);
    }
  }

  /**
   * Required assessment contract:
   * { offers: [{ offer_id, order_id }] }
   */
  async function getPendingOffersForRider({ riderId, nowMs = now() }) {
    const offers = await DispatchOfferModel.find({
      riderId,
      status: OFFER_STATUS.PENDING,
      expiresAt: { $gt: new Date(nowMs) },
    });

    return {
      offers: offers.map((offer) => ({
        offer_id: String(offer.id ?? offer._id),
        order_id: String(offer.orderId),
      })),
    };
  }

  async function acceptOffer({ riderId, offerId, nowMs = now() }) {
    const existingOffer = await DispatchOfferModel.findById(offerId);
    if (!existingOffer) {
      throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
    }

    if (String(existingOffer.riderId) !== String(riderId)) {
      throw ApiError.forbidden('You are not authorized to accept this offer', 'FORBIDDEN');
    }

    // Idempotent replay if already accepted by this rider.
    if (existingOffer.status === OFFER_STATUS.ACCEPTED) {
      const assignedOrder = await OrderModel.findById(existingOffer.orderId);
      if (assignedOrder && String(assignedOrder.riderId) === String(riderId)) {
        return {
          offer_id: String(existingOffer.id ?? existingOffer._id),
          order_id: String(existingOffer.orderId),
          rider_id: String(riderId),
          status: OFFER_STATUS.ACCEPTED,
          order_status: assignedOrder.status,
          idempotent: true,
        };
      }
    }

    if (existingOffer.status === OFFER_STATUS.EXPIRED) {
      throw ApiError.conflict('Offer has expired', null, 'OFFER_EXPIRED');
    }

    if (existingOffer.status !== OFFER_STATUS.PENDING) {
      throw ApiError.conflict(
        `Offer cannot be accepted in status ${existingOffer.status}`,
        { status: existingOffer.status },
        'OFFER_NOT_AVAILABLE'
      );
    }

    if (new Date(existingOffer.expiresAt).getTime() <= nowMs) {
      // Mark expired immediately and trigger next rider dispatch before returning 409.
      await expireOffer({ offerId, nowMs });
      throw ApiError.conflict('Offer has expired', null, 'OFFER_EXPIRED');
    }

    try {
      const result = await runInTransaction(async (session) => {
        const sessionOpts = session ? { session } : {};
        const respondedAt = new Date(nowMs);

        // 1. Atomically claim the PENDING non-expired offer.
        const claimedOffer = await DispatchOfferModel.findOneAndUpdate(
          {
            _id: existingOffer._id ?? existingOffer.id,
            riderId,
            status: OFFER_STATUS.PENDING,
            expiresAt: { $gt: respondedAt },
          },
          {
            $set: {
              status: OFFER_STATUS.ACCEPTED,
              respondedAt,
            },
          },
          { new: true, ...sessionOpts }
        );

        if (!claimedOffer) {
          throw ApiError.conflict('Offer is expired or no longer available', null, 'OFFER_EXPIRED');
        }

        // 2. Atomically reserve rider capacity ($expr guarantees activeOrders < capacity).
        const updatedProfile = await RiderProfileModel.findOneAndUpdate(
          {
            userId: riderId,
            isAvailable: { $ne: false },
            $expr: { $lt: ['$activeOrders', '$capacity'] },
          },
          { $inc: { activeOrders: 1 } },
          { new: true, ...sessionOpts }
        );

        if (!updatedProfile) {
          throw ApiError.conflict(
            'Rider is currently at maximum order capacity',
            null,
            'RIDER_AT_CAPACITY'
          );
        }

        // 3. Atomically assign the order ONLY if still READY and unassigned.
        const assignedOrder = await OrderModel.findOneAndUpdate(
          {
            _id: existingOffer.orderId,
            status: ORDER_STATUS.READY,
            riderId: null,
          },
          { $set: { riderId } },
          { new: true, ...sessionOpts }
        );

        if (!assignedOrder) {
          throw ApiError.conflict(
            'Order is already assigned to another rider or no longer ready for dispatch',
            null,
            'ORDER_ALREADY_ASSIGNED'
          );
        }

        // 4. Cancel any stray pending offers for this order.
        await DispatchOfferModel.updateMany(
          {
            orderId: existingOffer.orderId,
            _id: { $ne: existingOffer._id ?? existingOffer.id },
            status: OFFER_STATUS.PENDING,
          },
          {
            $set: {
              status: OFFER_STATUS.CANCELLED,
              respondedAt,
            },
          },
          sessionOpts
        );

        // 5. Append audit event without altering customer-facing order state (remains READY).
        await OrderEventModel.create(
          [
            {
              orderId: existingOffer.orderId,
              previousStatus: ORDER_STATUS.READY,
              newStatus: ORDER_STATUS.READY,
              actor: { id: riderId, role: 'RIDER' },
              timestamp: respondedAt,
              metadata: {
                event: 'rider.assigned',
                offerId: String(existingOffer._id ?? existingOffer.id),
                riderId: String(riderId),
                activeOrders: updatedProfile.activeOrders,
                capacity: updatedProfile.capacity,
              },
            },
          ],
          sessionOpts
        );

        return {
          _order: assignedOrder,
          response: {
            offer_id: String(claimedOffer.id ?? claimedOffer._id),
            order_id: String(assignedOrder.id ?? assignedOrder._id),
            rider_id: String(riderId),
            status: OFFER_STATUS.ACCEPTED,
            order_status: assignedOrder.status,
            idempotent: false,
          },
        };
      });

      if (typeof riderAssignedPublisher === 'function') {
        try {
          await riderAssignedPublisher({ order: result._order, riderId });
        } catch (err) {
          logger.warn(
            { err, orderId: result.response.order_id, riderId: String(riderId) },
            'Failed to publish rider.assigned tracking event'
          );
        }
      }

      return result.response;
    } catch (err) {
      if (isDuplicateOrConflictError(err)) {
        const latestOffer = await DispatchOfferModel.findById(offerId);
        if (latestOffer && latestOffer.status === OFFER_STATUS.ACCEPTED) {
          const latestOrder = await OrderModel.findById(latestOffer.orderId);
          if (latestOrder && String(latestOrder.riderId) === String(riderId)) {
            return {
              offer_id: String(latestOffer.id ?? latestOffer._id),
              order_id: String(latestOffer.orderId),
              rider_id: String(riderId),
              status: OFFER_STATUS.ACCEPTED,
              order_status: latestOrder.status,
              idempotent: true,
            };
          }
        }
        throw ApiError.conflict(
          'Order was already assigned concurrently',
          null,
          'ORDER_ALREADY_ASSIGNED'
        );
      }
      throw err;
    }
  }

  async function rejectOffer({ riderId, offerId, nowMs = now() }) {
    const existingOffer = await DispatchOfferModel.findById(offerId);
    if (!existingOffer) {
      throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
    }

    if (String(existingOffer.riderId) !== String(riderId)) {
      throw ApiError.forbidden('You are not authorized to reject this offer', 'FORBIDDEN');
    }

    const rejected = await DispatchOfferModel.findOneAndUpdate(
      {
        _id: existingOffer._id ?? existingOffer.id,
        riderId,
        status: OFFER_STATUS.PENDING,
      },
      {
        $set: {
          status: OFFER_STATUS.REJECTED,
          respondedAt: new Date(nowMs),
        },
      },
      { new: true }
    );

    if (!rejected) {
      throw ApiError.conflict(
        `Offer cannot be rejected in status ${existingOffer.status}`,
        { status: existingOffer.status },
        'OFFER_NOT_AVAILABLE'
      );
    }

    await enqueueDispatch({
      orderId: String(rejected.orderId),
      radiusStep: 0,
      retryAttempt: 0,
      delayMs: 0,
      reason: 'offer_rejected',
      jobIdSuffix: `rej-${offerId}`,
    });

    return {
      offer_id: String(rejected.id ?? rejected._id),
      order_id: String(rejected.orderId),
      rider_id: String(riderId),
      status: OFFER_STATUS.REJECTED,
    };
  }

  async function expireOffer({ offerId, nowMs = now() }) {
    const expired = await DispatchOfferModel.findOneAndUpdate(
      {
        _id: offerId,
        status: OFFER_STATUS.PENDING,
        expiresAt: { $lte: new Date(nowMs) },
      },
      {
        $set: {
          status: OFFER_STATUS.EXPIRED,
          respondedAt: new Date(nowMs),
        },
      },
      { new: true }
    );

    if (!expired) {
      return { expired: false, offerId: String(offerId) };
    }

    const order = await OrderModel.findById(expired.orderId);
    if (order && order.status === ORDER_STATUS.READY && !order.riderId) {
      await enqueueDispatch({
        orderId: String(expired.orderId),
        radiusStep: 0,
        retryAttempt: 0,
        delayMs: 0,
        reason: 'offer_expired',
        jobIdSuffix: `exp-${offerId}`,
      });
    }

    return {
      expired: true,
      offerId: String(expired.id ?? expired._id),
      orderId: String(expired.orderId),
    };
  }

  async function sweepExpiredOffers({ nowMs = now(), limit = 100 } = {}) {
    const expiredCandidates = await DispatchOfferModel.find({
      status: OFFER_STATUS.PENDING,
      expiresAt: { $lte: new Date(nowMs) },
    })
      .sort({ expiresAt: 1 })
      .limit(limit);

    const expiredOfferIds = [];
    for (const candidate of expiredCandidates) {
      const result = await expireOffer({
        offerId: String(candidate.id ?? candidate._id),
        nowMs,
      });
      if (result.expired) {
        expiredOfferIds.push(result.offerId);
      }
    }

    return {
      checkedCount: expiredCandidates.length,
      expiredCount: expiredOfferIds.length,
      expiredOfferIds,
    };
  }

  /**
   * Distributed-lock guarded recovery sweep for orders stuck in READY with no rider
   * and no active PENDING or ACCEPTED dispatch offer (e.g., transient enqueue failure or restart).
   * Uses deterministic bucketed job IDs so concurrent workers cannot duplicate dispatch jobs.
   */
  async function sweepUnassignedReadyOrders({
    nowMs = now(),
    gracePeriodMs = READY_DISPATCH_RECOVERY_GRACE_MS,
    bucketMs = READY_DISPATCH_RECOVERY_BUCKET_MS,
    limit = READY_DISPATCH_RECOVERY_BATCH_LIMIT,
    lockTtlMs = READY_DISPATCH_RECOVERY_LOCK_TTL_MS,
  } = {}) {
    const client = getRedis();
    const lockToken = crypto.randomUUID();
    const acquired = await client.set(
      READY_DISPATCH_RECOVERY_LOCK_KEY,
      lockToken,
      'PX',
      lockTtlMs,
      'NX'
    );

    if (acquired !== 'OK') {
      return {
        skipped: true,
        reason: 'lock_held',
        checkedCount: 0,
        recoveredCount: 0,
        recoveredOrderIds: [],
      };
    }

    try {
      const cutoff = new Date(nowMs - gracePeriodMs);
      const candidates = await OrderModel.find({
        status: ORDER_STATUS.READY,
        riderId: null,
        updatedAt: { $lte: cutoff },
      })
        .sort({ updatedAt: 1 })
        .limit(limit);

      const recoveredOrderIds = [];
      const bucket = Math.floor(nowMs / bucketMs);

      for (const order of candidates) {
        if (order.status !== ORDER_STATUS.READY || order.riderId) {
          continue;
        }

        const orderId = String(order.id ?? order._id);
        const existingOffers = await DispatchOfferModel.find({
          orderId: order._id ?? order.id,
        });

        // Never redispatch orders with an active PENDING or ACCEPTED offer.
        const hasActiveOffer = existingOffers.some(
          (offer) => offer.status === OFFER_STATUS.PENDING || offer.status === OFFER_STATUS.ACCEPTED
        );
        if (hasActiveOffer) {
          continue;
        }

        // Respect max retry bounds so genuinely exhausted orders do not loop forever.
        if (existingOffers.length >= maxAttempts) {
          continue;
        }

        await enqueueDispatch({
          orderId,
          radiusStep: Math.min(existingOffers.length, radiusStepsKm.length - 1),
          retryAttempt: existingOffers.length,
          delayMs: 0,
          reason: 'ready_recovery',
          jobIdSuffix: `rec-${bucket}`,
        });

        recoveredOrderIds.push(orderId);
      }

      return {
        skipped: false,
        checkedCount: candidates.length,
        recoveredCount: recoveredOrderIds.length,
        recoveredOrderIds,
      };
    } finally {
      await client
        .eval(RELEASE_LOCK_LUA, 1, READY_DISPATCH_RECOVERY_LOCK_KEY, lockToken)
        .catch(() => {});
    }
  }

  return {
    dispatchOrder,
    getPendingOffersForRider,
    acceptOffer,
    rejectOffer,
    expireOffer,
    sweepExpiredOffers,
    sweepUnassignedReadyOrders,
  };
}

export const dispatchService = createDispatchService();
export { RELEASE_LOCK_LUA };
