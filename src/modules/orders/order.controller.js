import { asyncHandler } from '../../utils/asyncHandler.js';
import { orderService as defaultOrderService } from './order.service.js';

export function createOrderController(service = defaultOrderService) {
  const createOrder = asyncHandler(async (req, res) => {
    const idempotencyKey = req.get('Idempotency-Key');

    const result = await service.createOrder({
      customer: req.user,
      payload: req.body,
      idempotencyKey,
    });

    if (result.replayed) {
      res.setHeader('X-Idempotent-Replay', 'true');
    }

    return res.status(result.statusCode).json(result.body);
  });

  const listOrders = asyncHandler(async (req, res) => {
    const result = await service.listOrders({
      user: req.user,
      page: req.query.page,
      limit: req.query.limit,
      status: req.query.status,
    });

    return res.status(200).json(result);
  });

  const getOrderById = asyncHandler(async (req, res) => {
    const order = await service.getOrderById({
      orderId: req.params.id,
      user: req.user,
    });

    return res.status(200).json(order);
  });

  const updateOrderStatus = asyncHandler(async (req, res) => {
    const order = await service.updateOrderStatus({
      orderId: req.params.id,
      nextStatus: req.body.status,
      reason: req.body.reason,
      metadata: req.body.metadata,
      user: req.user,
    });

    return res.status(200).json(order);
  });

  return {
    createOrder,
    listOrders,
    getOrderById,
    updateOrderStatus,
  };
}
