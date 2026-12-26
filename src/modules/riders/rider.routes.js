import { Router } from 'express';
import { authenticate as defaultAuthenticate, authorize } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ROLES } from '../auth/auth.constants.js';
import { riderIdParamsSchema, updateLocationSchema } from './rider.validator.js';
import { createRiderController } from './rider.controller.js';
import { riderLocationService as defaultRiderLocationService } from './riderLocation.service.js';
import { offerActionParamsSchema } from '../dispatch/dispatch.validator.js';
import { createDispatchController } from '../dispatch/dispatch.controller.js';
import { dispatchService as defaultDispatchService } from '../dispatch/dispatch.service.js';

export function createRiderRouter({
  locationService = defaultRiderLocationService,
  dispatchService = defaultDispatchService,
  authenticate = defaultAuthenticate,
  onLocationUpdated,
} = {}) {
  const router = Router();
  const riderController = createRiderController(
    locationService,
    onLocationUpdated !== undefined ? { onLocationUpdated } : undefined
  );
  const dispatchController = createDispatchController(dispatchService);

  router.post(
    '/:id/location',
    authenticate,
    authorize(ROLES.RIDER),
    validate({ params: riderIdParamsSchema, body: updateLocationSchema }),
    riderController.updateLocation
  );

  router.get(
    '/:id/offers',
    authenticate,
    authorize(ROLES.RIDER),
    validate({ params: riderIdParamsSchema }),
    dispatchController.getOffers
  );

  router.post(
    '/:id/offers/:offerId/accept',
    authenticate,
    authorize(ROLES.RIDER),
    validate({ params: offerActionParamsSchema }),
    dispatchController.acceptOffer
  );

  router.post(
    '/:id/offers/:offerId/reject',
    authenticate,
    authorize(ROLES.RIDER),
    validate({ params: offerActionParamsSchema }),
    dispatchController.rejectOffer
  );

  return router;
}
