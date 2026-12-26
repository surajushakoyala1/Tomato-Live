import { asyncHandler } from '../../utils/asyncHandler.js';
import { trackingGateway as defaultTrackingGateway } from '../../realtime/trackingGateway.js';
import { trackingService as defaultTrackingService } from './tracking.service.js';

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
    if (enableRedisSubscriber) {
      await gateway.ensureRedisSubscriber();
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
  });

  return {
    trackOrder,
  };
}
