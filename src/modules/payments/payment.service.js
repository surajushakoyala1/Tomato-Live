import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { getEnv } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { ROLES } from '../auth/auth.constants.js';
import { Order } from '../orders/order.model.js';
import { OrderEvent } from '../orders/orderEvent.model.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../orders/order.constants.js';
import {
  PAYMENT_PROVIDERS,
  PAYMENT_RECORD_STATUS,
  PAYMENT_SESSION_OUTCOMES,
  PAYMENT_SESSION_STATUS,
  PAYMENT_SESSION_TTL_MS,
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_PROCESSING_STATUS,
  WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
} from './payment.constants.js';
import { Payment } from './payment.model.js';
import { PaymentSession } from './paymentSession.model.js';
import { WebhookEvent } from './webhookEvent.model.js';
import { buildSignatureHeader, verifyWebhookSignature } from './webhookSignature.js';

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

function normalizeId(value) {
  if (value === null || value === undefined) {
    return null;
  }
  return value.toString();
}

export function serializePaymentSession(session, { orderPaymentStatus } = {}) {
  if (!session) {
    return null;
  }
  const raw = typeof session.toObject === 'function' ? session.toObject() : session;

  return {
    sessionId: raw.sessionId,
    orderId: normalizeId(raw.orderId),
    provider: raw.provider ?? PAYMENT_PROVIDERS.MOCK_GATEWAY,
    amount: raw.amount,
    currency: raw.currency ?? 'INR',
    status: raw.status,
    ...(orderPaymentStatus ? { paymentStatus: orderPaymentStatus } : {}),
    expiresAt: raw.expiresAt,
    completedAt: raw.completedAt ?? null,
    createdAt: raw.createdAt ?? null,
    demoOnly: true,
  };
}

export function createPaymentService({
  OrderModel = Order,
  OrderEventModel = OrderEvent,
  PaymentModel = Payment,
  PaymentSessionModel = PaymentSession,
  WebhookEventModel = WebhookEvent,
  runInTransaction = defaultRunInTransaction,
  getWebhookSecret = () => getEnv().WEBHOOK_SECRET,
  toleranceSeconds = WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
  getNow = () => new Date(),
  sessionTtlMs = PAYMENT_SESSION_TTL_MS,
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

        const freshOrder = await OrderModel.findById(order._id ?? order.id, null, sessionOpts);
        if (!freshOrder) {
          throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
        }

        if (
          eventType === WEBHOOK_EVENT_TYPES.PAYMENT_SUCCEEDED &&
          freshOrder.paymentStatus === PAYMENT_STATUS.PAID
        ) {
          throw ApiError.conflict(
            'Order has already been paid',
            { orderId: String(freshOrder._id ?? freshOrder.id) },
            'ORDER_ALREADY_PAID'
          );
        }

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

        if (eventType === WEBHOOK_EVENT_TYPES.PAYMENT_SUCCEEDED) {
          await PaymentModel.create(
            [
              {
                orderId: freshOrder._id ?? freshOrder.id,
                providerEventId,
                provider: PAYMENT_PROVIDERS.MOCK_GATEWAY,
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
                provider: PAYMENT_PROVIDERS.MOCK_GATEWAY,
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

  async function resolveDuplicateSession(sessionId, orderId) {
    for (let attempt = 0; attempt < replayPollAttempts; attempt += 1) {
      const current = await PaymentSessionModel.findOne({ sessionId });
      if (!current) {
        return null;
      }

      if (
        current.status === PAYMENT_SESSION_STATUS.SUCCEEDED ||
        current.status === PAYMENT_SESSION_STATUS.FAILED
      ) {
        const order = await OrderModel.findById(orderId);
        return {
          statusCode: 200,
          body: {
            session: serializePaymentSession(current, {
              orderPaymentStatus: order?.paymentStatus,
            }),
            orderId: normalizeId(current.orderId),
            paymentStatus:
              order?.paymentStatus ??
              (current.status === PAYMENT_SESSION_STATUS.SUCCEEDED
                ? PAYMENT_STATUS.PAID
                : PAYMENT_STATUS.FAILED),
            eventId: current.providerEventId ?? null,
            duplicate: true,
            webhookVerified: true,
          },
        };
      }

      if (current.status === PAYMENT_SESSION_STATUS.EXPIRED) {
        throw ApiError.conflict(
          'Payment session has expired. Please start a new payment session.',
          { sessionId },
          'PAYMENT_SESSION_EXPIRED'
        );
      }

      await sleep(replayPollDelayMs);
    }

    throw ApiError.conflict(
      'Payment session is currently being processed. Please retry shortly.',
      { sessionId },
      'PAYMENT_SESSION_IN_PROGRESS'
    );
  }

  async function createPaymentSession({ orderId, user }) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    const order = await OrderModel.findById(orderId);
    if (!order) {
      throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    if (user.role !== ROLES.CUSTOMER || String(order.customerId) !== String(user.id)) {
      throw ApiError.forbidden(
        'Only the ordering customer can initiate payment for this order',
        'FORBIDDEN'
      );
    }

    if (order.paymentStatus === PAYMENT_STATUS.PAID) {
      throw ApiError.conflict(
        'Order has already been paid',
        { orderId: normalizeId(order._id ?? order.id) },
        'ORDER_ALREADY_PAID'
      );
    }

    if (order.status !== ORDER_STATUS.PLACED) {
      throw ApiError.conflict(
        `Order in status ${order.status} is not eligible for payment`,
        { orderId: normalizeId(order._id ?? order.id), status: order.status },
        'ORDER_NOT_PAYABLE'
      );
    }

    const now = getNow();
    const existingActive = await PaymentSessionModel.findOne({
      orderId: order._id ?? order.id,
      customerId: user.id,
      status: PAYMENT_SESSION_STATUS.CREATED,
      expiresAt: { $gt: now },
    });

    if (existingActive) {
      return {
        statusCode: 200,
        body: serializePaymentSession(existingActive, {
          orderPaymentStatus: order.paymentStatus,
        }),
      };
    }

    const sessionId = `mock_sess_${crypto.randomBytes(12).toString('hex')}`;
    const expiresAt = new Date(now.getTime() + sessionTtlMs);

    const createdDocs = await PaymentSessionModel.create([
      {
        sessionId,
        orderId: order._id ?? order.id,
        customerId: user.id,
        provider: PAYMENT_PROVIDERS.MOCK_GATEWAY,
        amount: order.total,
        currency: 'INR',
        status: PAYMENT_SESSION_STATUS.CREATED,
        providerEventId: null,
        expiresAt,
        completedAt: null,
      },
    ]);
    const session = Array.isArray(createdDocs) ? createdDocs[0] : createdDocs;

    return {
      statusCode: 201,
      body: serializePaymentSession(session, {
        orderPaymentStatus: order.paymentStatus,
      }),
    };
  }

  async function getPaymentSession({ sessionId, user }) {
    const session = await PaymentSessionModel.findOne({ sessionId });
    if (!session) {
      throw ApiError.notFound('Payment session not found', 'PAYMENT_SESSION_NOT_FOUND');
    }

    if (user.role !== ROLES.ADMIN && String(session.customerId) !== String(user.id)) {
      throw ApiError.forbidden(
        'You do not have permission to view this payment session',
        'FORBIDDEN'
      );
    }

    const now = getNow();
    let currentSession = session;
    if (
      session.status === PAYMENT_SESSION_STATUS.CREATED &&
      new Date(session.expiresAt).getTime() <= now.getTime()
    ) {
      currentSession =
        (await PaymentSessionModel.findOneAndUpdate(
          { sessionId, status: PAYMENT_SESSION_STATUS.CREATED },
          { $set: { status: PAYMENT_SESSION_STATUS.EXPIRED } },
          { new: true }
        )) ?? session;
    }

    const order = await OrderModel.findById(currentSession.orderId);
    return serializePaymentSession(currentSession, {
      orderPaymentStatus: order?.paymentStatus,
    });
  }

  async function completeMockPaymentSession({ sessionId, outcome, user }) {
    const session = await PaymentSessionModel.findOne({ sessionId });
    if (!session) {
      throw ApiError.notFound('Payment session not found', 'PAYMENT_SESSION_NOT_FOUND');
    }

    if (user.role !== ROLES.CUSTOMER || String(session.customerId) !== String(user.id)) {
      throw ApiError.forbidden(
        'Only the ordering customer can complete this payment session',
        'FORBIDDEN'
      );
    }

    // Idempotent replay for already-completed sessions.
    if (
      session.status === PAYMENT_SESSION_STATUS.SUCCEEDED ||
      session.status === PAYMENT_SESSION_STATUS.FAILED
    ) {
      const order = await OrderModel.findById(session.orderId);
      return {
        statusCode: 200,
        body: {
          session: serializePaymentSession(session, {
            orderPaymentStatus: order?.paymentStatus,
          }),
          orderId: normalizeId(session.orderId),
          paymentStatus:
            order?.paymentStatus ??
            (session.status === PAYMENT_SESSION_STATUS.SUCCEEDED
              ? PAYMENT_STATUS.PAID
              : PAYMENT_STATUS.FAILED),
          eventId: session.providerEventId ?? null,
          duplicate: true,
          webhookVerified: true,
        },
      };
    }

    const now = getNow();
    if (
      session.status === PAYMENT_SESSION_STATUS.EXPIRED ||
      new Date(session.expiresAt).getTime() <= now.getTime()
    ) {
      if (session.status === PAYMENT_SESSION_STATUS.CREATED) {
        await PaymentSessionModel.findOneAndUpdate(
          { sessionId, status: PAYMENT_SESSION_STATUS.CREATED },
          { $set: { status: PAYMENT_SESSION_STATUS.EXPIRED } },
          { new: true }
        );
      }
      throw ApiError.conflict(
        'Payment session has expired. Please start a new payment session.',
        { sessionId },
        'PAYMENT_SESSION_EXPIRED'
      );
    }

    // Atomically claim the session before invoking the signed webhook pipeline.
    const claimed = await PaymentSessionModel.findOneAndUpdate(
      {
        sessionId,
        status: PAYMENT_SESSION_STATUS.CREATED,
        expiresAt: { $gt: now },
      },
      { $set: { status: PAYMENT_SESSION_STATUS.PROCESSING } },
      { new: true }
    );

    if (!claimed) {
      const duplicate = await resolveDuplicateSession(sessionId, session.orderId);
      if (duplicate) {
        return duplicate;
      }
      throw ApiError.conflict(
        'Payment session is no longer active. Please start a new payment session.',
        { sessionId },
        'PAYMENT_SESSION_NOT_ACTIVE'
      );
    }

    try {
      const order = await OrderModel.findById(claimed.orderId);
      if (!order) {
        throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
      }

      if (order.paymentStatus === PAYMENT_STATUS.PAID) {
        throw ApiError.conflict(
          'Order has already been paid',
          { orderId: normalizeId(order._id ?? order.id) },
          'ORDER_ALREADY_PAID'
        );
      }

      if (order.status !== ORDER_STATUS.PLACED) {
        throw ApiError.conflict(
          `Order in status ${order.status} is not eligible for payment`,
          { orderId: normalizeId(order._id ?? order.id), status: order.status },
          'ORDER_NOT_PAYABLE'
        );
      }

      // Build trusted webhook payload strictly from server-side DB order total.
      const providerEventId = `evt_mock_${claimed.sessionId}`;
      const eventType =
        outcome === PAYMENT_SESSION_OUTCOMES.SUCCEEDED
          ? WEBHOOK_EVENT_TYPES.PAYMENT_SUCCEEDED
          : WEBHOOK_EVENT_TYPES.PAYMENT_FAILED;

      const eventPayload = {
        id: providerEventId,
        type: eventType,
        data: {
          order_id: normalizeId(order._id ?? order.id),
          amount: order.total,
        },
      };

      const rawBody = Buffer.from(JSON.stringify(eventPayload), 'utf8');
      const secret = getWebhookSecret();
      const nowSeconds = Math.floor(now.getTime() / 1000);

      // Sign server-side and verify via the exact production HMAC-SHA256 verification function.
      const signatureHeader = buildSignatureHeader({
        secret,
        timestamp: nowSeconds,
        rawBody,
      });

      const { timestamp } = verifyWebhookSignature({
        headerValue: signatureHeader,
        rawBody,
        secret,
        toleranceSeconds,
        nowSeconds,
      });

      const webhookResult = await processWebhookEvent({
        event: eventPayload,
        rawBody,
        signatureTimestamp: timestamp,
      });

      const terminalStatus =
        outcome === PAYMENT_SESSION_OUTCOMES.SUCCEEDED
          ? PAYMENT_SESSION_STATUS.SUCCEEDED
          : PAYMENT_SESSION_STATUS.FAILED;

      const completedSession =
        (await PaymentSessionModel.findOneAndUpdate(
          { sessionId, status: PAYMENT_SESSION_STATUS.PROCESSING },
          {
            $set: {
              status: terminalStatus,
              providerEventId,
              completedAt: getNow(),
            },
          },
          { new: true }
        )) ?? claimed;

      return {
        statusCode: 200,
        body: {
          session: serializePaymentSession(completedSession, {
            orderPaymentStatus: webhookResult.body?.paymentStatus,
          }),
          orderId: normalizeId(order._id ?? order.id),
          paymentStatus: webhookResult.body?.paymentStatus,
          eventId: providerEventId,
          duplicate: Boolean(webhookResult.body?.duplicate),
          webhookVerified: true,
        },
      };
    } catch (err) {
      // Release claim back to CREATED if webhook execution failed so customer can safely retry.
      await PaymentSessionModel.findOneAndUpdate(
        { sessionId, status: PAYMENT_SESSION_STATUS.PROCESSING },
        { $set: { status: PAYMENT_SESSION_STATUS.CREATED } },
        { new: true }
      );
      throw err;
    }
  }

  return {
    processWebhookEvent,
    createPaymentSession,
    getPaymentSession,
    completeMockPaymentSession,
  };
}

export const paymentService = createPaymentService();
