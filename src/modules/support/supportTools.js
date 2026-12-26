import { Type } from '@google/genai';
import { z } from 'zod';
import { Order } from '../orders/order.model.js';
import { OrderEvent } from '../orders/orderEvent.model.js';
import { riderLocationService as defaultRiderLocationService } from '../riders/riderLocation.service.js';
import { etaService as defaultEtaService } from '../tracking/eta.service.js';
import { classifyOrderDelay } from './delayClassifier.js';

const orderIdArgSchema = z.object({
  orderId: z.string().trim().min(1, 'orderId is required'),
});

export const SUPPORT_TOOL_DECLARATIONS = [
  {
    name: 'getOrderDetails',
    description:
      'Returns verified details for the authorized order (status, paymentStatus, total, rider assignment, items, delivery location, timestamps).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING, description: 'The order ID to inspect.' },
      },
      required: ['orderId'],
    },
  },
  {
    name: 'getRiderLocation',
    description:
      'Returns the latest verified GPS location and online/offline status for the rider assigned to the order.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING, description: 'The order ID to look up rider location for.' },
      },
      required: ['orderId'],
    },
  },
  {
    name: 'calculateETA',
    description:
      'Calculates an approximate ETA from the assigned rider position to the delivery destination.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: {
          type: Type.STRING,
          description: 'The order ID to calculate approximate ETA for.',
        },
      },
      required: ['orderId'],
    },
  },
  {
    name: 'getOrderTimeline',
    description: 'Returns chronological status and operational events recorded for the order.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING, description: 'The order ID to inspect timeline events for.' },
      },
      required: ['orderId'],
    },
  },
  {
    name: 'classifyDelay',
    description:
      'Runs deterministic rules over verified order, timeline, location, and ETA data to classify any delay category.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING, description: 'The order ID to classify delay for.' },
      },
      required: ['orderId'],
    },
  },
];

export function createSupportTools({
  authorizedOrderId,
  OrderModel = Order,
  OrderEventModel = OrderEvent,
  locationService = defaultRiderLocationService,
  eta = defaultEtaService,
  now = () => Date.now(),
}) {
  function assertAuthorizedOrderArg(rawArgs) {
    const parsed = orderIdArgSchema.safeParse(rawArgs);
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          error: 'INVALID_ARGUMENTS',
          message: 'orderId argument is missing or invalid.',
        },
      };
    }

    // Prompt-injection protection: pin tool execution strictly to the pre-authorized orderId.
    if (String(parsed.data.orderId) !== String(authorizedOrderId)) {
      return {
        ok: false,
        error: {
          error: 'ACCESS_DENIED',
          message: 'Tool access is restricted strictly to the authorized order.',
        },
      };
    }

    return { ok: true, orderId: String(authorizedOrderId) };
  }

  async function loadOrder() {
    return OrderModel.findById(authorizedOrderId);
  }

  async function getOrderDetails(args) {
    const guard = assertAuthorizedOrderArg(args);
    if (!guard.ok) return guard.error;

    const order = await loadOrder();
    if (!order) {
      return { available: false, reason: 'order_not_found' };
    }

    return {
      available: true,
      id: String(order.id ?? order._id),
      status: order.status,
      paymentStatus: order.paymentStatus,
      total: order.total,
      riderAssigned: Boolean(order.riderId),
      riderId: order.riderId ? String(order.riderId) : null,
      items: (order.items ?? []).map((item) => ({
        name: item.name,
        quantity: item.quantity,
      })),
      deliveryLocation: order.deliveryLocation ?? null,
      createdAt: order.createdAt ?? null,
      updatedAt: order.updatedAt ?? null,
    };
  }

  async function getRiderLocation(args) {
    const guard = assertAuthorizedOrderArg(args);
    if (!guard.ok) return guard.error;

    const order = await loadOrder();
    if (!order) {
      return { available: false, reason: 'order_not_found' };
    }
    if (!order.riderId) {
      return { available: false, reason: 'no_rider_assigned' };
    }

    const location = await locationService.getRiderLocation(String(order.riderId), {
      nowMs: now(),
    });
    if (!location || location.lat === null || location.lng === null) {
      return {
        available: false,
        reason: 'rider_location_unavailable',
        riderId: String(order.riderId),
      };
    }

    return {
      available: true,
      riderId: String(order.riderId),
      lat: location.lat,
      lng: location.lng,
      heading: location.heading ?? null,
      speed: location.speed ?? null,
      status: location.status,
      isOnline: location.isOnline,
      lastSeen: location.lastSeen,
      ageMs: location.ageMs ?? null,
    };
  }

  async function calculateETA(args) {
    const guard = assertAuthorizedOrderArg(args);
    if (!guard.ok) return guard.error;

    const order = await loadOrder();
    if (!order) {
      return { available: false, reason: 'order_not_found' };
    }
    if (!order.riderId) {
      return { available: false, reason: 'no_rider_assigned' };
    }

    const location = await locationService.getRiderLocation(String(order.riderId), {
      nowMs: now(),
    });
    if (!location || location.lat === null || location.lng === null) {
      return { available: false, reason: 'rider_location_unavailable' };
    }

    if (!location.isOnline) {
      return {
        available: false,
        reason: 'rider_location_stale_or_offline',
        lastSeen: location.lastSeen,
      };
    }

    const estimate = await eta.estimateEta({
      from: { lat: location.lat, lng: location.lng },
      to: order.deliveryLocation,
      speedKmh: location.speed ?? undefined,
    });

    if (!estimate) {
      return { available: false, reason: 'insufficient_coordinates' };
    }

    return {
      available: true,
      ...estimate,
    };
  }

  async function getOrderTimeline(args) {
    const guard = assertAuthorizedOrderArg(args);
    if (!guard.ok) return guard.error;

    const rawEvents = await OrderEventModel.find({ orderId: authorizedOrderId });
    const events = [...rawEvents].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

    return {
      available: true,
      count: events.length,
      events: events.map((event) => ({
        previousStatus: event.previousStatus ?? null,
        newStatus: event.newStatus,
        actorRole: event.actor?.role ?? 'UNKNOWN',
        timestamp: event.timestamp,
        metadata: event.metadata ?? {},
      })),
    };
  }

  async function classifyDelay(args) {
    const guard = assertAuthorizedOrderArg(args);
    if (!guard.ok) return guard.error;

    const order = await loadOrder();
    if (!order) {
      return { available: false, reason: 'order_not_found' };
    }

    const timeline = await getOrderTimeline({ orderId: authorizedOrderId });
    const location = await getRiderLocation({ orderId: authorizedOrderId });
    const etaResult = await calculateETA({ orderId: authorizedOrderId });

    const classification = classifyOrderDelay({
      order,
      events: timeline.events ?? [],
      riderLocation: location.available ? location : null,
      eta: etaResult.available ? etaResult : null,
      nowMs: now(),
    });

    return {
      available: true,
      ...classification,
    };
  }

  const registry = {
    getOrderDetails,
    getRiderLocation,
    calculateETA,
    getOrderTimeline,
    classifyDelay,
  };

  async function executeTool(name, args) {
    if (!Object.hasOwn(registry, name)) {
      return {
        error: 'UNKNOWN_TOOL',
        message: `Tool '${name}' is not permitted.`,
      };
    }
    return registry[name](args);
  }

  return {
    executeTool,
    getOrderDetails,
    getRiderLocation,
    calculateETA,
    getOrderTimeline,
    classifyDelay,
  };
}
