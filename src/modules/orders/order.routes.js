import { Router } from 'express';
import { authenticate as defaultAuthenticate, authorize } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ROLES } from '../auth/auth.constants.js';
import {
  createOrderSchema,
  listOrdersQuerySchema,
  orderIdParamsSchema,
  updateOrderStatusSchema,
} from './order.validator.js';
import { createOrderController } from './order.controller.js';
import { orderService as defaultOrderService } from './order.service.js';
import { createTrackingController } from '../tracking/tracking.controller.js';

export function createOrderRouter({
  service = defaultOrderService,
  authenticate = defaultAuthenticate,
  trackingOptions,
} = {}) {
  const router = Router();
  const controller = createOrderController(service);
  const trackingController = createTrackingController(trackingOptions);

  router.get('/', authenticate, validate({ query: listOrdersQuerySchema }), controller.listOrders);

  router.post(
    '/',
    authenticate,
    authorize(ROLES.CUSTOMER),
    validate({ body: createOrderSchema }),
    controller.createOrder
  );

  router.get(
    '/:id/track',
    authenticate,
    validate({ params: orderIdParamsSchema }),
    trackingController.trackOrder
  );

  router.get(
    '/:id',
    authenticate,
    validate({ params: orderIdParamsSchema }),
    controller.getOrderById
  );

  router.post(
    '/:id/status',
    authenticate,
    validate({ params: orderIdParamsSchema, body: updateOrderStatusSchema }),
    controller.updateOrderStatus
  );

  return router;
}
