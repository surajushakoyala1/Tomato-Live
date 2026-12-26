import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../config/logger.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { trackingService as defaultTrackingService } from '../tracking/tracking.service.js';
import { riderLocationService as defaultRiderLocationService } from './riderLocation.service.js';

export function createRiderController(
  locationService = defaultRiderLocationService,
  {
    onLocationUpdated = (payload) =>
      defaultTrackingService.publishRiderLocationForActiveOrders(payload),
  } = {}
) {
  const updateLocation = asyncHandler(async (req, res) => {
    const riderId = req.params.id;

    // Only authenticated riders can update their own location.
    if (String(req.user.id) !== String(riderId)) {
      throw ApiError.forbidden('You can only update your own location', 'FORBIDDEN');
    }

    const result = await locationService.updateLocation({
      riderId,
      lat: req.body.lat,
      lng: req.body.lng,
      heading: req.body.heading,
      speed: req.body.speed,
    });

    if (typeof onLocationUpdated === 'function') {
      try {
        await onLocationUpdated({ riderId, location: result });
      } catch (err) {
        logger.warn({ err, riderId }, 'Failed broadcasting rider location tracking update');
      }
    }

    return res.status(200).json(result);
  });

  return {
    updateLocation,
  };
}
