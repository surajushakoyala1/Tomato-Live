import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { ROLES } from '../auth/auth.constants.js';
import { Restaurant } from '../restaurants/restaurant.model.js';
import { RiderProfile } from '../riders/riderProfile.model.js';
import { DispatchOffer } from '../dispatch/dispatchOffer.model.js';
import { OFFER_STATUS } from '../dispatch/dispatch.constants.js';
import { enqueueDispatchJob as defaultEnqueueDispatchJob } from '../../queues/dispatch.queue.js';
import { trackingService as defaultTrackingService } from '../tracking/tracking.service.js';
import { logger } from '../../config/logger.js';
import { IDEMPOTENCY_STATUS, ORDER_STATUS, PAYMENT_STATUS } from './order.constants.js';
import { Order } from './order.model.js';
import { OrderEvent } from './orderEvent.model.js';
import { IdempotencyRecord } from './idempotencyRecord.model.js';
import { assertCanTransitionOrder } from './orderStateMachine.js';

function roundMoney(amountInMinorUnits) {
  return Math.round(amountInMinorUnits) / 100;
}

function normalizeId(value) {
  if (value === null || value === undefined) {
    return null;
  }
  return value.toString();
}

export function serializeOrder(order) {
  if (!order) {
    return null;
  }

  const raw = typeof order.toObject === 'function' ? order.toObject() : order;

  return {
    id: normalizeId(raw.id ?? raw._id),
    status: raw.status,
    total: raw.total,
    paymentStatus: raw.paymentStatus,
    customerId: normalizeId(raw.customerId),
    restaurantId: normalizeId(raw.restaurantId),
    riderId: normalizeId(raw.riderId),
    items: (raw.items ?? []).map((item) => ({
      itemId: item.itemId,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      subtotal: item.subtotal,
    })),
    deliveryLocation: raw.deliveryLocation
      ? {
          lat: raw.deliveryLocation.lat,
          lng: raw.deliveryLocation.lng,
          ...(raw.deliveryLocation.address ? { address: raw.deliveryLocation.address } : {}),
        }
      : null,
    ...(raw.cancelledAt ? { cancelledAt: raw.cancelledAt } : {}),
    ...(raw.cancellationReason ? { cancellationReason: raw.cancellationReason } : {}),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

function canonicalizeValue(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalizeValue(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

export function hashOrderPayload({ restaurantId, items, deliveryLocation }) {
  const aggregatedItems = new Map();
  for (const item of items) {
    aggregatedItems.set(item.itemId, (aggregatedItems.get(item.itemId) ?? 0) + item.quantity);
  }

  const normalized = {
    restaurantId: String(restaurantId),
    items: [...aggregatedItems.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([itemId, quantity]) => ({ itemId, quantity })),
    deliveryLocation: {
      lat: deliveryLocation.lat,
      lng: deliveryLocation.lng,
      ...(deliveryLocation.address ? { address: deliveryLocation.address.trim() } : {}),
    },
  };

  const serialized = JSON.stringify(canonicalizeValue(normalized));
  return crypto.createHash('sha256').update(serialized).digest('hex');
}

export function calculateOrderFromMenu(restaurant, requestedItems) {
  const menuById = new Map((restaurant.menu ?? []).map((item) => [item.itemId, item]));
  const aggregatedQuantities = new Map();

  for (const item of requestedItems) {
    const menuItem = menuById.get(item.itemId);
    if (!menuItem) {
      throw ApiError.badRequest(
        `Menu item '${item.itemId}' does not exist for this restaurant`,
        { itemId: item.itemId },
        'INVALID_MENU_ITEM'
      );
    }
    if (menuItem.isAvailable === false) {
      throw ApiError.badRequest(
        `Menu item '${item.itemId}' is currently unavailable`,
        { itemId: item.itemId },
        'ITEM_UNAVAILABLE'
      );
    }

    aggregatedQuantities.set(
      item.itemId,
      (aggregatedQuantities.get(item.itemId) ?? 0) + item.quantity
    );
  }

  let totalMinorUnits = 0;
  const orderItems = [];

  for (const [itemId, quantity] of aggregatedQuantities.entries()) {
    const menuItem = menuById.get(itemId);
    const unitMinorUnits = Math.round(menuItem.price * 100);
    const subtotalMinorUnits = unitMinorUnits * quantity;
    totalMinorUnits += subtotalMinorUnits;

    orderItems.push({
      itemId: menuItem.itemId,
      name: menuItem.name,
      price: roundMoney(unitMinorUnits),
      quantity,
      subtotal: roundMoney(subtotalMinorUnits),
    });
  }

  return {
    items: orderItems,
    total: roundMoney(totalMinorUnits),
  };
}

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

export function createOrderService({
  OrderModel = Order,
  OrderEventModel = OrderEvent,
  RestaurantModel = Restaurant,
  IdempotencyModel = IdempotencyRecord,
  RiderProfileModel = RiderProfile,
  DispatchOfferModel = DispatchOffer,
  dispatchPublisher = defaultEnqueueDispatchJob,
  statusPublisher = (payload) => defaultTrackingService.publishOrderStatus(payload),
  runInTransaction = defaultRunInTransaction,
  replayPollAttempts = 20,
  replayPollDelayMs = 50,
} = {}) {
  async function resolveExistingIdempotencyRecord({ customerId, key, requestHash }) {
    for (let attempt = 0; attempt < replayPollAttempts; attempt += 1) {
      const existing = await IdempotencyModel.findOne({ customerId, key });
      if (!existing) {
        return null;
      }

      if (existing.requestHash !== requestHash) {
        throw ApiError.conflict(
          'Idempotency-Key was already used with a different request payload',
          null,
          'IDEMPOTENCY_KEY_CONFLICT'
        );
      }

      if (existing.status === IDEMPOTENCY_STATUS.COMPLETED && existing.responseBody) {
        return {
          statusCode: existing.responseStatus ?? 201,
          body: existing.responseBody,
          replayed: true,
        };
      }

      await sleep(replayPollDelayMs);
    }

    throw ApiError.conflict(
      'A request with this Idempotency-Key is currently being processed',
      null,
      'IDEMPOTENCY_IN_PROGRESS'
    );
  }

  async function createOrder({ customer, payload, idempotencyKey }) {
    const trimmedKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
    if (!trimmedKey) {
      throw ApiError.badRequest(
        'Idempotency-Key header is required',
        null,
        'IDEMPOTENCY_KEY_REQUIRED'
      );
    }

    const requestHash = hashOrderPayload(payload);
    const customerId = customer.id;

    // Fast path: check for existing record before hitting restaurant lookup or starting transaction
    const existingFast = await IdempotencyModel.findOne({ customerId, key: trimmedKey });
    if (existingFast) {
      if (existingFast.requestHash !== requestHash) {
        throw ApiError.conflict(
          'Idempotency-Key was already used with a different request payload',
          null,
          'IDEMPOTENCY_KEY_CONFLICT'
        );
      }
      if (existingFast.status === IDEMPOTENCY_STATUS.COMPLETED && existingFast.responseBody) {
        return {
          statusCode: existingFast.responseStatus ?? 201,
          body: existingFast.responseBody,
          replayed: true,
        };
      }
    }

    const restaurant = await RestaurantModel.findById(payload.restaurantId);
    if (!restaurant || !restaurant.isActive) {
      throw ApiError.notFound('Restaurant not found or inactive', 'RESTAURANT_NOT_FOUND');
    }

    const { items, total } = calculateOrderFromMenu(restaurant, payload.items);

    try {
      const created = await runInTransaction(async (session) => {
        const sessionOpts = session ? { session } : {};

        const [record] = await IdempotencyModel.create(
          [
            {
              customerId,
              key: trimmedKey,
              requestHash,
              status: IDEMPOTENCY_STATUS.IN_PROGRESS,
            },
          ],
          sessionOpts
        );

        const [order] = await OrderModel.create(
          [
            {
              customerId,
              restaurantId: restaurant._id ?? restaurant.id,
              riderId: null,
              items,
              total,
              status: ORDER_STATUS.PLACED,
              paymentStatus: PAYMENT_STATUS.PENDING,
              deliveryLocation: {
                lat: payload.deliveryLocation.lat,
                lng: payload.deliveryLocation.lng,
                ...(payload.deliveryLocation.address
                  ? { address: payload.deliveryLocation.address }
                  : {}),
              },
              idempotencyKey: trimmedKey,
            },
          ],
          sessionOpts
        );

        await OrderEventModel.create(
          [
            {
              orderId: order._id ?? order.id,
              previousStatus: null,
              newStatus: ORDER_STATUS.PLACED,
              actor: {
                id: customerId,
                role: customer.role,
              },
              timestamp: new Date(),
              metadata: {
                idempotencyKey: trimmedKey,
                itemCount: items.length,
                total,
              },
            },
          ],
          sessionOpts
        );

        const responseBody = serializeOrder(order);

        record.status = IDEMPOTENCY_STATUS.COMPLETED;
        record.orderId = order._id ?? order.id;
        record.responseStatus = 201;
        record.responseBody = responseBody;
        await record.save(sessionOpts);

        return {
          statusCode: 201,
          body: responseBody,
          replayed: false,
        };
      });

      return created;
    } catch (err) {
      if (isDuplicateOrConflictError(err)) {
        const replayed = await resolveExistingIdempotencyRecord({
          customerId,
          key: trimmedKey,
          requestHash,
        });
        if (replayed) {
          return replayed;
        }
      }
      throw err;
    }
  }

  async function listOrders({ user, page = 1, limit = 20, status } = {}) {
    let ownershipFilter = null;

    if (user.role === ROLES.ADMIN) {
      ownershipFilter = {};
    } else if (user.role === ROLES.CUSTOMER) {
      ownershipFilter = { customerId: user.id };
    } else if (user.role === ROLES.RIDER) {
      ownershipFilter = { riderId: user.id };
    } else if (user.role === ROLES.RESTAURANT) {
      const ownedQuery = RestaurantModel.find({ ownerId: user.id });
      const ownedRestaurants =
        ownedQuery && typeof ownedQuery.select === 'function'
          ? await ownedQuery.select('_id')
          : await ownedQuery;
      const ownedIds = (ownedRestaurants ?? [])
        .map((restaurant) => restaurant?._id ?? restaurant?.id)
        .filter(Boolean);

      if (ownedIds.length === 0) {
        return {
          orders: [],
          pagination: {
            page,
            limit,
            total: 0,
            totalPages: 1,
          },
        };
      }

      ownershipFilter = { restaurantId: { $in: ownedIds } };
    } else {
      throw ApiError.forbidden('You do not have permission to list orders', 'FORBIDDEN');
    }

    const filter = status ? { ...ownershipFilter, status } : ownershipFilter;
    const skip = (page - 1) * limit;

    const [docs, total] = await Promise.all([
      OrderModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
      OrderModel.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      orders: docs.map(serializeOrder),
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  async function getOrderById({ orderId, user }) {
    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    if (user.role === ROLES.ADMIN) {
      return serializeOrder(order);
    }

    if (user.role === ROLES.CUSTOMER && String(order.customerId) === String(user.id)) {
      return serializeOrder(order);
    }

    if (user.role === ROLES.RIDER && order.riderId && String(order.riderId) === String(user.id)) {
      return serializeOrder(order);
    }

    if (user.role === ROLES.RESTAURANT) {
      const restaurant = await RestaurantModel.findById(order.restaurantId);
      if (restaurant && String(restaurant.ownerId) === String(user.id)) {
        return serializeOrder(order);
      }
    }

    throw ApiError.forbidden('You do not have permission to view this order', 'FORBIDDEN');
  }

  async function updateOrderStatus({ orderId, nextStatus, reason, metadata = {}, user }) {
    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    let restaurant = null;
    if (user.role === ROLES.RESTAURANT) {
      restaurant = await RestaurantModel.findById(order.restaurantId);
    }

    assertCanTransitionOrder({ order, nextStatus, user, restaurant });

    const previousStatus = order.status;

    const updatedOrder = await runInTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const setUpdate = {
        status: nextStatus,
      };

      if (nextStatus === ORDER_STATUS.CANCELLED) {
        setUpdate.cancelledAt = new Date();
        setUpdate.cancelledBy = {
          id: user.id,
          role: user.role,
        };
        if (reason) {
          setUpdate.cancellationReason = reason;
        }
      }

      const updated = await OrderModel.findOneAndUpdate(
        { _id: order._id ?? order.id, status: previousStatus },
        { $set: setUpdate },
        { new: true, ...sessionOpts }
      );

      if (!updated) {
        throw ApiError.conflict(
          'Order status was modified concurrently. Please retry.',
          { previousStatus, nextStatus },
          'CONCURRENT_STATUS_UPDATE'
        );
      }

      await OrderEventModel.create(
        [
          {
            orderId: updated._id ?? updated.id,
            previousStatus,
            newStatus: nextStatus,
            actor: {
              id: user.id,
              role: user.role,
            },
            timestamp: new Date(),
            metadata: {
              ...metadata,
              ...(reason ? { reason } : {}),
            },
          },
        ],
        sessionOpts
      );

      // Cancel pending dispatch offers when an order is cancelled.
      if (
        nextStatus === ORDER_STATUS.CANCELLED &&
        typeof DispatchOfferModel?.updateMany === 'function'
      ) {
        await DispatchOfferModel.updateMany(
          { orderId: updated._id ?? updated.id, status: OFFER_STATUS.PENDING },
          { $set: { status: OFFER_STATUS.CANCELLED, respondedAt: new Date() } },
          sessionOpts
        );
      }

      // Release rider capacity atomically when an assigned order concludes.
      if (
        (nextStatus === ORDER_STATUS.DELIVERED || nextStatus === ORDER_STATUS.CANCELLED) &&
        updated.riderId &&
        typeof RiderProfileModel?.findOneAndUpdate === 'function'
      ) {
        await RiderProfileModel.findOneAndUpdate(
          { userId: updated.riderId, activeOrders: { $gt: 0 } },
          { $inc: { activeOrders: -1 } },
          { new: true, ...sessionOpts }
        );
      }

      return updated;
    });

    // Asynchronously enqueue dispatch ONLY after committing READY transition.
    // Dispatch NEVER executes inside the HTTP request.
    if (
      nextStatus === ORDER_STATUS.READY &&
      !updatedOrder.riderId &&
      typeof dispatchPublisher === 'function'
    ) {
      try {
        await dispatchPublisher({
          orderId: String(updatedOrder._id ?? updatedOrder.id),
          radiusStep: 0,
          retryAttempt: 0,
          reason: 'order_ready',
        });
      } catch (err) {
        logger.error(
          { err, orderId: String(updatedOrder._id ?? updatedOrder.id) },
          'Failed to enqueue dispatch job after order became READY; recovery sweep will retry'
        );
      }
    }

    // Publish real-time tracking status event via Redis Pub/Sub.
    if (typeof statusPublisher === 'function') {
      try {
        await statusPublisher({ order: updatedOrder, previousStatus });
      } catch (err) {
        logger.warn(
          { err, orderId: String(updatedOrder._id ?? updatedOrder.id) },
          'Failed to publish order.status tracking event'
        );
      }
    }

    return serializeOrder(updatedOrder);
  }

  return {
    createOrder,
    listOrders,
    getOrderById,
    updateOrderStatus,
  };
}

export const orderService = createOrderService();
