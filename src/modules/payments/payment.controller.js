import { getEnv } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { webhookPayloadSchema } from './payment.validator.js';
import { verifyWebhookSignature } from './webhookSignature.js';
import { paymentService as defaultPaymentService } from './payment.service.js';
import { WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS } from './payment.constants.js';

export function createPaymentController({
  service = defaultPaymentService,
  getWebhookSecret = () => getEnv().WEBHOOK_SECRET,
  toleranceSeconds = WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
  getNowSeconds = () => Math.floor(Date.now() / 1000),
} = {}) {
  const handleWebhook = asyncHandler(async (req, res) => {
    const rawBody = req.body;

    // 1. Verify HMAC-SHA256 signature against exact raw bytes BEFORE parsing JSON.
    const { timestamp } = verifyWebhookSignature({
      headerValue: req.get('X-Signature'),
      rawBody,
      secret: getWebhookSecret(),
      toleranceSeconds,
      nowSeconds: getNowSeconds(),
    });

    // 2. Parse verified raw payload strictly.
    let parsedJson;
    try {
      parsedJson = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw ApiError.badRequest('Malformed JSON webhook payload', null, 'INVALID_JSON');
    }

    // 3. Validate event schema and supported event type.
    const validation = webhookPayloadSchema.safeParse(parsedJson);
    if (!validation.success) {
      const hasUnsupportedType = validation.error.issues.some((issue) => issue.path[0] === 'type');
      const details = validation.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      throw ApiError.badRequest(
        hasUnsupportedType ? 'Unsupported webhook event type' : 'Invalid webhook payload',
        details,
        hasUnsupportedType ? 'UNSUPPORTED_EVENT_TYPE' : 'VALIDATION_ERROR'
      );
    }

    // 4. Process payment transactionally and idempotently.
    const result = await service.processWebhookEvent({
      event: validation.data,
      rawBody,
      signatureTimestamp: timestamp,
    });

    return res.status(result.statusCode).json(result.body);
  });

  const createSession = asyncHandler(async (req, res) => {
    const result = await service.createPaymentSession({
      orderId: req.body.orderId,
      user: req.user,
    });
    return res.status(result.statusCode).json(result.body);
  });

  const getSession = asyncHandler(async (req, res) => {
    const session = await service.getPaymentSession({
      sessionId: req.params.sessionId,
      user: req.user,
    });
    return res.status(200).json(session);
  });

  const completeSession = asyncHandler(async (req, res) => {
    const result = await service.completeMockPaymentSession({
      sessionId: req.params.sessionId,
      outcome: req.body.outcome,
      user: req.user,
    });
    return res.status(result.statusCode).json(result.body);
  });

  return {
    handleWebhook,
    createSession,
    getSession,
    completeSession,
  };
}
