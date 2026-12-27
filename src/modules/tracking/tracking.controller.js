import { asyncHandler } from '../../utils/asyncHandler.js';
import { logger } from '../../config/logger.js';
import { ORDER_STATUS } from '../orders/order.constants.js';
import { trackingGateway as defaultTrackingGateway } from '../../realtime/trackingGateway.js';
import { trackingService as defaultTrackingService } from './tracking.service.js';

const TERMINAL_ORDER_STATUSES = new Set([ORDER_STATUS.DELIVERED, ORDER_STATUS.CANCELLED]);

export function createTrackingController({
  service = defaultTrackingService,
  gateway = defaultTrackingGateway,
  enableRedisSubscriber = true,
} = {}) {
  const trackOrder = asyncHandler(async (req, res) => {
    const orderId = req.params.id;

    // 1. Verify authentication & ownership BEFORE opening SSE stream headers.
    const order = await service.verifyOrderAccess({ orderId, user: req.user });

    // 2. Ensure shared Redis Pub/Sub subscriber is connected for multi-instance fan-out.
    // Do not fail SSE connection opening if Redis Pub/Sub is temporarily unavailable;
    // gateway falls back to local broadcast until subscriber recovers.
    if (enableRedisSubscriber) {
      try {
        await gateway.ensureRedisSubscriber();
      } catch (err) {
        logger.warn(
          { err, orderId },
          'Redis tracking subscriber unavailable; falling back to local SSE broadcast'
        );
      }
    }

    const lastEventId = req.get('Last-Event-ID') ?? null;

    // 3. Open SSE connection and register cleanup/heartbeats.
    const client = gateway.addSubscriber({
      orderId,
      req,
      res,
      lastEventId,
    });

    if (lastEventId) {
      client.write(`: reconnected after ${lastEventId}\n\n`);
    }

    // 4. Send initial snapshot so new and reconnecting clients resync immediately.
    const initialEvents = await service.buildInitialEvents(order);
    for (const item of initialEvents) {
      client.sendEvent(item.event, item.data);
    }

    // 5. Close stream cleanly for orders already in a terminal state to avoid idle sockets.
    if (TERMINAL_ORDER_STATUSES.has(order.status)) {
      client.cleanup();
    }
  });

  return {
    trackOrder,
  };
}
