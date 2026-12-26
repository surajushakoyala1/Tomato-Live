import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import { Order } from '../orders/order.model.js';
import { OrderEvent } from '../orders/orderEvent.model.js';
import { PAYMENT_STATUS } from '../orders/order.constants.js';
import {
  PAYMENT_RECORD_STATUS,
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_PROCESSING_STATUS,
} from './payment.constants.js';
import { Payment } from './payment.model.js';
import { WebhookEvent } from './webhookEvent.model.js';

function toMinorUnits(amount) {
  return Math.round(amount * 100);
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

export function createPaymentService({
  OrderModel = Order,
  OrderEventModel = OrderEvent,
  PaymentModel = Payment,
  WebhookEventModel = WebhookEvent,
  runInTransaction = defaultRunInTransaction,
  replayPollAttempts = 20,
  replayPollDelayMs = 50,
} = {}) {
  async function resolveDuplicateWebhookEvent(providerEventId) {
    for (let attempt = 0; attempt < replayPollAttempts; attempt += 1) {
      const existing = await WebhookEventModel.findOne({ providerEventId });
      if (!existing) {
        return null;
      }

      if (existing.status === WEBHOOK_PROCESSING_STATUS.PROCESSED) {
        return {
          statusCode: 200,
          body: {
            received: true,
            duplicate: true,
            eventId: providerEventId,
            status: 'already_processed',
          },
        };
      }

      await sleep(replayPollDelayMs);
    }

    throw ApiError.conflict(
      'Webhook event is currently being processed',
      null,
      'WEBHOOK_IN_PROGRESS'
    );
  }

  async function processWebhookEvent({ event, rawBody, signatureTimestamp }) {
    const providerEventId = event.id;
    const eventType = event.type;
    const orderId = event.data.order_id;
    const amount = event.data.amount;
    const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');

    // Fast idempotency check
    const existingEvent = await WebhookEventModel.findOne({ providerEventId });
    if (existingEvent && existingEvent.status === WEBHOOK_PROCESSING_STATUS.PROCESSED) {
      return {
        statusCode: 200,
        body: {
          received: true,
          duplicate: true,
          eventId: providerEventId,
          status: 'already_processed',
        },
      };
    }

    if (!mongoose.isValidObjectId(orderId)) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    if (toMinorUnits(amount) !== toMinorUnits(order.total)) {
      throw ApiError.badRequest(
        'Webhook amount does not match order total',
        { expectedAmount: order.total, receivedAmount: amount },
        'AMOUNT_MISMATCH'
      );
    }

    try {
      const result = await runInTransaction(async (session) => {
        const sessionOpts = session ? { session } : {};

        const [webhookRecord] = await WebhookEventModel.create(
          [
            {
              providerEventId,
              eventType,
              orderId: String(order._id ?? order.id),
              signatureTimestamp,
              payloadHash,
              status: WEBHOOK_PROCESSING_STATUS.PROCESSING,
            },
          ],
          sessionOpts
        );

        const freshOrder = await OrderModel.findById(order._id ?? order.id, null, sessionOpts);
        if (!freshOrder) {
          throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
        }

        if (eventType === WEBHOOK_EVENT_TYPES.PAYMENT_SUCCEEDED) {
          if (freshOrder.paymentStatus === PAYMENT_STATUS.PAID) {
            throw ApiError.conflict(
              'Order has already been paid',
              { orderId: String(freshOrder._id ?? freshOrder.id) },
              'ORDER_ALREADY_PAID'
            );
          }

          await PaymentModel.create(
            [
              {
                orderId: freshOrder._id ?? freshOrder.id,
                providerEventId,
                amount,
                status: PAYMENT_RECORD_STATUS.SUCCEEDED,
                rawEventType: eventType,
                processedAt: new Date(),
              },
            ],
            sessionOpts
          );

          const updatedOrder = await OrderModel.findOneAndUpdate(
            {
              _id: freshOrder._id ?? freshOrder.id,
              paymentStatus: { $ne: PAYMENT_STATUS.PAID },
            },
            { $set: { paymentStatus: PAYMENT_STATUS.PAID } },
            { new: true, ...sessionOpts }
          );

          if (!updatedOrder) {
            throw ApiError.conflict('Order has already been paid', null, 'ORDER_ALREADY_PAID');
          }

          await OrderEventModel.create(
            [
              {
                orderId: freshOrder._id ?? freshOrder.id,
                previousStatus: freshOrder.status,
                newStatus: freshOrder.status,
                actor: { id: null, role: 'SYSTEM' },
                timestamp: new Date(),
                metadata: {
                  event: eventType,
                  providerEventId,
                  amount,
                  paymentStatus: PAYMENT_STATUS.PAID,
                },
              },
            ],
            sessionOpts
          );
        } else if (eventType === WEBHOOK_EVENT_TYPES.PAYMENT_FAILED) {
          await PaymentModel.create(
            [
              {
                orderId: freshOrder._id ?? freshOrder.id,
                providerEventId,
                amount,
                status: PAYMENT_RECORD_STATUS.FAILED,
                rawEventType: eventType,
                processedAt: new Date(),
              },
            ],
            sessionOpts
          );

          // Never downgrade an already PAID order due to a late failure webhook.
          if (freshOrder.paymentStatus !== PAYMENT_STATUS.PAID) {
            await OrderModel.findOneAndUpdate(
              {
                _id: freshOrder._id ?? freshOrder.id,
                paymentStatus: { $ne: PAYMENT_STATUS.PAID },
              },
              { $set: { paymentStatus: PAYMENT_STATUS.FAILED } },
              { new: true, ...sessionOpts }
            );
          }

          await OrderEventModel.create(
            [
              {
                orderId: freshOrder._id ?? freshOrder.id,
                previousStatus: freshOrder.status,
                newStatus: freshOrder.status,
                actor: { id: null, role: 'SYSTEM' },
                timestamp: new Date(),
                metadata: {
                  event: eventType,
                  providerEventId,
                  amount,
                  paymentStatus:
                    freshOrder.paymentStatus === PAYMENT_STATUS.PAID
                      ? PAYMENT_STATUS.PAID
                      : PAYMENT_STATUS.FAILED,
                },
              },
            ],
            sessionOpts
          );
        }

        webhookRecord.status = WEBHOOK_PROCESSING_STATUS.PROCESSED;
        webhookRecord.processedAt = new Date();
        await webhookRecord.save(sessionOpts);

        return {
          statusCode: 200,
          body: {
            received: true,
            duplicate: false,
            eventId: providerEventId,
            orderId: String(freshOrder._id ?? freshOrder.id),
            paymentStatus:
              eventType === WEBHOOK_EVENT_TYPES.PAYMENT_SUCCEEDED
                ? PAYMENT_STATUS.PAID
                : freshOrder.paymentStatus === PAYMENT_STATUS.PAID
                  ? PAYMENT_STATUS.PAID
                  : PAYMENT_STATUS.FAILED,
          },
        };
      });

      return result;
    } catch (err) {
      if (isDuplicateOrConflictError(err)) {
        const duplicateResponse = await resolveDuplicateWebhookEvent(providerEventId);
        if (duplicateResponse) {
          return duplicateResponse;
        }
      }
      throw err;
    }
  }

  return {
    processWebhookEvent,
  };
}

export const paymentService = createPaymentService();
