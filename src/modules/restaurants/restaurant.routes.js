import { Router } from 'express';
import { authenticate as defaultAuthenticate, authorize } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ROLES } from '../auth/auth.constants.js';
import {
  getRestaurantMenuQuerySchema,
  listRestaurantOrdersQuerySchema,
  listRestaurantsQuerySchema,
  restaurantIdParamsSchema,
} from './restaurant.validator.js';
import { createRestaurantController } from './restaurant.controller.js';
import { restaurantService as defaultRestaurantService } from './restaurant.service.js';

export function createRestaurantRouter({
  service = defaultRestaurantService,
  authenticate = defaultAuthenticate,
} = {}) {
  const router = Router();
  const controller = createRestaurantController(service);

  router.get('/', validate({ query: listRestaurantsQuerySchema }), controller.listRestaurants);

  // Must be registered BEFORE /:id routes so "mine" is never parsed as an ObjectId param.
  router.get(
    '/mine',
    authenticate,
    authorize(ROLES.RESTAURANT, ROLES.ADMIN),
    controller.listOwnedRestaurants
  );

  router.get(
    '/:id/menu',
    validate({ params: restaurantIdParamsSchema, query: getRestaurantMenuQuerySchema }),
    controller.getRestaurantMenu
  );

  router.get(
    '/:id/orders',
    authenticate,
    authorize(ROLES.RESTAURANT, ROLES.ADMIN),
    validate({ params: restaurantIdParamsSchema, query: listRestaurantOrdersQuerySchema }),
    controller.listRestaurantOrders
  );

  return router;
}
