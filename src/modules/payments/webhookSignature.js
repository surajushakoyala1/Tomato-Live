import crypto from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import { WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS } from './payment.constants.js';

const HEX_SHA256_REGEX = /^[0-9a-fA-F]{64}$/;
const DIGITS_ONLY_REGEX = /^\d+$/;

export function parseSignatureHeader(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') {
    throw ApiError.unauthorized('Missing X-Signature header', 'MISSING_SIGNATURE');
  }

  const parts = headerValue
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  let timestampRaw = null;
  let signatureHex = null;

  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      throw ApiError.unauthorized('Malformed X-Signature header', 'INVALID_SIGNATURE');
    }

    const key = part.slice(0, eqIndex).trim();
    const value = part.slice(eqIndex + 1).trim();

    if (key === 't') {
      if (timestampRaw !== null) {
        throw ApiError.unauthorized(
          'Duplicate timestamp in X-Signature header',
          'INVALID_SIGNATURE'
        );
      }
      timestampRaw = value;
    } else if (key === 'v1') {
      if (signatureHex !== null) {
        throw ApiError.unauthorized(
          'Duplicate signature in X-Signature header',
          'INVALID_SIGNATURE'
        );
      }
      signatureHex = value;
    }
  }

  if (!timestampRaw || !signatureHex) {
    throw ApiError.unauthorized(
      'X-Signature header must include t and v1 values',
      'INVALID_SIGNATURE'
    );
  }

  if (!DIGITS_ONLY_REGEX.test(timestampRaw)) {
    throw ApiError.unauthorized('Invalid timestamp in X-Signature header', 'INVALID_SIGNATURE');
  }

  if (!HEX_SHA256_REGEX.test(signatureHex)) {
    throw ApiError.unauthorized(
      'Invalid signature format in X-Signature header',
      'INVALID_SIGNATURE'
    );
  }

  const timestamp = Number.parseInt(timestampRaw, 10);
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
    throw ApiError.unauthorized('Invalid timestamp in X-Signature header', 'INVALID_SIGNATURE');
  }

  return { timestamp, signatureHex: signatureHex.toLowerCase() };
}

export function computeWebhookSignature({ secret, timestamp, rawBody }) {
  const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const signedPayload = Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), bodyBuffer]);

  return crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
}

export function buildSignatureHeader({ secret, timestamp, rawBody }) {
  const v1 = computeWebhookSignature({ secret, timestamp, rawBody });
  return `t=${timestamp},v1=${v1}`;
}

export function verifyWebhookSignature({
  headerValue,
  rawBody,
  secret,
  toleranceSeconds = WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  if (!secret) {
    throw ApiError.internal('Webhook secret is not configured', 'WEBHOOK_CONFIG_ERROR');
  }

  if (!Buffer.isBuffer(rawBody)) {
    throw ApiError.badRequest('Raw webhook body is required', null, 'INVALID_RAW_BODY');
  }

  const { timestamp, signatureHex } = parseSignatureHeader(headerValue);

  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    throw ApiError.unauthorized(
      `Webhook signature timestamp outside tolerance of ${toleranceSeconds} seconds`,
      'SIGNATURE_EXPIRED'
    );
  }

  const expectedHex = computeWebhookSignature({ secret, timestamp, rawBody });
  const expectedBuffer = Buffer.from(expectedHex, 'hex');
  const receivedBuffer = Buffer.from(signatureHex, 'hex');

  if (
    expectedBuffer.length !== receivedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    throw ApiError.unauthorized('Invalid webhook signature', 'INVALID_SIGNATURE');
  }

  return { timestamp };
}
