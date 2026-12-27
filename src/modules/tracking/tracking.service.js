import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../config/logger.js';
import { ROLES } from '../auth/auth.constants.js';
import { Order } from '../orders/order.model.js';
import { ORDER_STATUS } from '../orders/order.constants.js';
import { riderLocationService as defaultRiderLocationService } from '../riders/riderLocation.service.js';
import { trackingGateway as defaultTrackingGateway } from '../../realtime/trackingGateway.js';
import { etaService as defaultEtaService } from './eta.service.js';
import { TRACKING_EVENTS } from './tracking.constants.js';

export function createTrackingService({
  OrderModel = Order,
  locationService = defaultRiderLocationService,
  eta = defaultEtaService,
  gateway = defaultTrackingGateway,
} = {}) {
  async function verifyOrderAccess({ orderId, user }) {
    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    const isAdmin = user.role === ROLES.ADMIN;
    const isOwningCustomer =
      user.role === ROLES.CUSTOMER && String(order.customerId) === String(user.id);

    if (!isAdmin && !isOwningCustomer) {
      throw ApiError.forbidden('You do not have permission to track this order', 'FORBIDDEN');
    }

    return order;
  }

  async function buildInitialEvents(order) {
    const orderId = String(order.id ?? order._id);
    const events = [
      {
        event: TRACKING_EVENTS.ORDER_STATUS,
        data: {
          orderId,
          status: order.status,
          paymentStatus: order.paymentStatus,
          updatedAt: order.updatedAt ?? new Date().toISOString(),
        },
      },
    ];

    if (order.riderId) {
      events.push({
        event: TRACKING_EVENTS.RIDER_ASSIGNED,
        data: {
          orderId,
          riderId: String(order.riderId),
          assignedAt: order.updatedAt ?? new Date().toISOString(),
        },
      });

      try {
        const location = await locationService.getRiderLocation(String(order.riderId));
        if (location && location.lat !== null && location.lng !== null) {
          const etaResult = await eta.estimateEta({
            from: { lat: location.lat, lng: location.lng },
            to: order.deliveryLocation,
            speedKmh: location.speed ?? undefined,
          });

          events.push({
            event: TRACKING_EVENTS.RIDER_LOCATION,
            data: {
              orderId,
              riderId: String(order.riderId),
              lat: location.lat,
              lng: location.lng,
              ...(location.heading !== null ? { heading: location.heading } : {}),
              ...(location.speed !== null ? { speed: location.speed } : {}),
              ...(etaResult ? { etaMinutes: etaResult.etaMinutes, approximate: true } : {}),
              isOnline: location.isOnline,
              updatedAt: location.lastSeen,
            },
          });

          if (etaResult) {
            events.push({
              event: TRACKING_EVENTS.DELIVERY_ETA,
              data: {
                orderId,
                ...etaResult,
                updatedAt: location.lastSeen,
              },
            });
          }
        }
      } catch (err) {
        logger.warn({ err, orderId }, 'Failed loading initial rider location for SSE snapshot');
      }
    }

    return events;
  }

  async function publishOrderStatus({ order, previousStatus }) {
    const orderId = String(order.id ?? order._id);
    return gateway.publishEvent(orderId, TRACKING_EVENTS.ORDER_STATUS, {
      orderId,
      status: order.status,
      ...(previousStatus ? { previousStatus } : {}),
      paymentStatus: order.paymentStatus,
      updatedAt: order.updatedAt ?? new Date().toISOString(),
    });
  }

  async function publishRiderAssigned({ order, riderId }) {
    const orderId = String(order.id ?? order._id);
    const assignedAt = new Date().toISOString();

    await gateway.publishEvent(orderId, TRACKING_EVENTS.RIDER_ASSIGNED, {
      orderId,
      riderId: String(riderId),
      assignedAt,
    });

    // If rider already has a fresh location, push an initial location + ETA update.
    try {
      const location = await locationService.getRiderLocation(String(riderId));
      if (location && location.lat !== null && location.lng !== null && order.deliveryLocation) {
        const etaResult = await eta.estimateEta({
          from: { lat: location.lat, lng: location.lng },
          to: order.deliveryLocation,
          speedKmh: location.speed ?? undefined,
        });

        await gateway.publishEvent(orderId, TRACKING_EVENTS.RIDER_LOCATION, {
          orderId,
          riderId: String(riderId),
          lat: location.lat,
          lng: location.lng,
          ...(etaResult ? { etaMinutes: etaResult.etaMinutes, approximate: true } : {}),
          updatedAt: location.lastSeen,
        });

        if (etaResult) {
          await gateway.publishEvent(orderId, TRACKING_EVENTS.DELIVERY_ETA, {
            orderId,
            ...etaResult,
            updatedAt: location.lastSeen,
          });
        }
      }
    } catch (err) {
      logger.warn({ err, orderId, riderId }, 'Failed publishing initial rider location on assign');
    }
  }

  async function publishRiderLocationForActiveOrders({ riderId, location }) {
    let activeOrders = [];
    try {
      activeOrders = await OrderModel.find({
        riderId,
        status: { $in: [ORDER_STATUS.READY, ORDER_STATUS.PICKED_UP] },
      });
    } catch (err) {
      logger.warn({ err, riderId }, 'Failed querying active orders for rider location broadcast');
      return [];
    }

    const published = [];
    for (const order of activeOrders) {
      const orderId = String(order.id ?? order._id);
      const etaResult = await eta.estimateEta({
        from: { lat: location.lat, lng: location.lng },
        to: order.deliveryLocation,
        speedKmh: location.speed,
      });

      const locEvent = await gateway.publishEvent(orderId, TRACKING_EVENTS.RIDER_LOCATION, {
        orderId,
        riderId: String(riderId),
        lat: location.lat,
        lng: location.lng,
        ...(location.heading !== undefined ? { heading: location.heading } : {}),
        ...(location.speed !== undefined ? { speed: location.speed } : {}),
        ...(etaResult ? { etaMinutes: etaResult.etaMinutes, approximate: true } : {}),
        isOnline: location.isOnline ?? true,
        updatedAt: location.lastSeen ?? new Date().toISOString(),
      });
      published.push(locEvent);

      if (etaResult) {
        const etaEvent = await gateway.publishEvent(orderId, TRACKING_EVENTS.DELIVERY_ETA, {
          orderId,
          ...etaResult,
          updatedAt: location.lastSeen ?? new Date().toISOString(),
        });
        published.push(etaEvent);
      }
    }

    return published;
  }

  return {
    verifyOrderAccess,
    buildInitialEvents,
    publishOrderStatus,
    publishRiderAssigned,
    publishRiderLocationForActiveOrders,
    gateway,
  };
}

export const trackingService = createTrackingService();
