/**
 * Development-only payment webhook simulator CLI.
 *
 * Signs and sends a payment event to POST /api/payments/webhook using the existing
 * HMAC-SHA256 webhookSignature helper. NEVER modifies MongoDB directly.
 *
 * Safety guards:
 * - Strictly refuses to run when NODE_ENV === 'production'.
 * - Strictly refuses non-loopback target URLs so simulated events cannot be sent to production.
 * - Never prints WEBHOOK_SECRET or the computed signature.
 *
 * Usage:
 *   npm run simulate:payment -- --order-id=<id> --amount=<total>
 *   npm run simulate:payment -- --order-id=<id> --amount=<total> --type=payment.failed
 *   npm run simulate:payment -- --order-id=<id> --amount=<total> --event-id=evt_dev_123 --url=http://localhost:5000
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../src/config/env.js';
import { buildSignatureHeader } from '../src/modules/payments/webhookSignature.js';
import {
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_EVENT_TYPE_VALUES,
} from '../src/modules/payments/payment.constants.js';

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function parseSimulatorArgs(argv = [], defaultPort = 5000) {
  const args = {};
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const eqIdx = raw.indexOf('=');
    if (eqIdx === -1) continue;
    const key = raw.slice(2, eqIdx).trim();
    const value = raw.slice(eqIdx + 1).trim();
    args[key] = value;
  }

  const orderId = args['order-id'] ?? '';
  if (!OBJECT_ID_REGEX.test(orderId)) {
    throw new Error('Missing or invalid --order-id (expected 24-character MongoDB ObjectId).');
  }

  const rawAmount = args.amount;
  const amount = Number(rawAmount);
  if (rawAmount === undefined || rawAmount === '' || !Number.isFinite(amount) || amount < 0) {
    throw new Error(
      'Missing or invalid --amount (expected non-negative number matching order total).'
    );
  }

  const eventType = args.type || WEBHOOK_EVENT_TYPES.PAYMENT_SUCCEEDED;
  if (!WEBHOOK_EVENT_TYPE_VALUES.includes(eventType)) {
    throw new Error(
      `Invalid --type '${eventType}'. Allowed values: ${WEBHOOK_EVENT_TYPE_VALUES.join(', ')}.`
    );
  }

  const eventId =
    args['event-id'] ||
    `evt_dev_${orderId.slice(-6)}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const baseUrl = (args.url || `http://localhost:${defaultPort}`).replace(/\/+$/, '');

  return {
    orderId,
    amount,
    eventType,
    eventId,
    baseUrl,
  };
}

export function assertDevelopmentOnly({ nodeEnv, baseUrl }) {
  if (nodeEnv === 'production') {
    throw new Error(
      'Refusing to run payment simulator when NODE_ENV=production. This tool is strictly for local development.'
    );
  }

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error(`Invalid --url '${baseUrl}'. Provide a valid http://localhost:<port> URL.`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol '${parsed.protocol}'. Use http:// or https://.`);
  }

  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      `Refusing to send simulated payment webhook to non-loopback host '${parsed.hostname}'. Target localhost/127.0.0.1 only.`
    );
  }
}

export function buildSimulatedWebhookRequest({
  orderId,
  amount,
  eventType = WEBHOOK_EVENT_TYPES.PAYMENT_SUCCEEDED,
  eventId,
  webhookSecret,
  timestamp = Math.floor(Date.now() / 1000),
}) {
  if (!webhookSecret) {
    throw new Error('WEBHOOK_SECRET is not configured.');
  }

  const payload = {
    id: eventId,
    type: eventType,
    data: {
      order_id: orderId,
      amount,
    },
  };

  const rawBody = JSON.stringify(payload);
  const signatureHeader = buildSignatureHeader({
    secret: webhookSecret,
    timestamp,
    rawBody: Buffer.from(rawBody, 'utf8'),
  });

  return {
    rawBody,
    payload,
    headers: {
      'Content-Type': 'application/json',
      'X-Signature': signatureHeader,
    },
    timestamp,
  };
}

const defaultLog = {
  info: (msg) => process.stdout.write(`${msg}\n`),
};

export async function runPaymentSimulator({
  argv = process.argv.slice(2),
  envLoader = loadEnv,
  fetchImpl = fetch,
  log = defaultLog,
} = {}) {
  const env = envLoader();
  const options = parseSimulatorArgs(argv, env.PORT);

  assertDevelopmentOnly({
    nodeEnv: env.NODE_ENV,
    baseUrl: options.baseUrl,
  });

  const { rawBody, payload, headers } = buildSimulatedWebhookRequest({
    orderId: options.orderId,
    amount: options.amount,
    eventType: options.eventType,
    eventId: options.eventId,
    webhookSecret: env.WEBHOOK_SECRET,
  });

  const endpoint = `${options.baseUrl}/api/payments/webhook`;
  log.info(
    `[DEV ONLY] Sending signed ${payload.type} webhook (${payload.id}) for order ${options.orderId} (amount: ${options.amount}) to ${endpoint}`
  );

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers,
    body: rawBody,
  });

  const text = await response.text();
  let parsedBody = text;
  try {
    parsedBody = JSON.parse(text);
  } catch {
    // Keep raw text when response is not JSON.
  }

  log.info(`Webhook response: HTTP ${response.status}`);
  log.info(typeof parsedBody === 'string' ? parsedBody : JSON.stringify(parsedBody, null, 2));

  if (!response.ok) {
    process.exitCode = 1;
  }

  return { status: response.status, body: parsedBody, eventId: payload.id };
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  runPaymentSimulator().catch((err) => {
    process.stderr.write(`[simulate-payment] ${err.message}\n`);
    process.exit(1);
  });
}
