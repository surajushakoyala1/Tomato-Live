import crypto from 'node:crypto';
import { createRedisClient, getRedisClient } from '../config/redis.js';
import { logger } from '../config/logger.js';
import { ORDER_STATUS } from '../modules/orders/order.constants.js';
import {
  SSE_HEARTBEAT_INTERVAL_MS,
  SSE_RETRY_MS,
  TRACKING_CHANNEL_PATTERN,
  TRACKING_CHANNEL_PREFIX,
  TRACKING_EVENTS,
  getTrackingChannel,
} from '../modules/tracking/tracking.constants.js';

const TERMINAL_ORDER_STATUSES = new Set([ORDER_STATUS.DELIVERED, ORDER_STATUS.CANCELLED]);

export function formatSseEvent({ id, event, data }) {
  const lines = [];
  if (id !== undefined && id !== null) {
    lines.push(`id: ${id}`);
  }
  if (event) {
    lines.push(`event: ${event}`);
  }
  lines.push(`data: ${JSON.stringify(data)}`);
  return `${lines.join('\n')}\n\n`;
}

export function createTrackingGateway({
  getPublisherClient = getRedisClient,
  createSubscriberClient = () => {
    const url = process.env.REDIS_URL;
    return createRedisClient(url, { name: 'tracking-subscriber' });
  },
  heartbeatIntervalMs = SSE_HEARTBEAT_INTERVAL_MS,
  retryMs = SSE_RETRY_MS,
} = {}) {
  // Map<orderId, Set<subscriber>>
  const rooms = new Map();
  let subscriberClient = null;
  let subscribePromise = null;
  let subscriberReady = false;

  function broadcastLocal(orderId, message) {
    const key = String(orderId);
    const room = rooms.get(key);
    if (!room || room.size === 0) {
      return 0;
    }

    const frame = formatSseEvent(message);
    const isTerminalStatus =
      message?.event === TRACKING_EVENTS.ORDER_STATUS &&
      TERMINAL_ORDER_STATUSES.has(message?.data?.status);
    let delivered = 0;

    for (const client of [...room]) {
      if (client.closed) {
        client.cleanup();
        continue;
      }
      try {
        client.write(frame);
        delivered += 1;
        // Cleanly end streams once an order reaches a terminal state (DELIVERED/CANCELLED).
        if (isTerminalStatus) {
          client.cleanup();
        }
      } catch (err) {
        logger.warn({ err, orderId: key }, 'Failed writing SSE event; cleaning up client');
        client.cleanup();
      }
    }

    return delivered;
  }

  async function ensureRedisSubscriber() {
    if (subscriberClient && subscriberReady) {
      return subscriberClient;
    }
    if (subscribePromise) {
      return subscribePromise;
    }

    subscribePromise = (async () => {
      const client = createSubscriberClient();
      const resetSubscriber = () => {
        if (subscriberClient === client) {
          subscriberClient = null;
          subscriberReady = false;
          subscribePromise = null;
        }
      };

      client.on('pmessage', (_pattern, channel, rawMessage) => {
        if (!channel.startsWith(TRACKING_CHANNEL_PREFIX)) {
          return;
        }
        const orderId = channel.slice(TRACKING_CHANNEL_PREFIX.length);
        try {
          const parsed = JSON.parse(rawMessage);
          broadcastLocal(orderId, parsed);
        } catch (err) {
          logger.warn({ err, channel }, 'Malformed tracking pub/sub message');
        }
      });

      client.on('end', () => {
        logger.warn('Tracking Redis subscriber ended; will re-subscribe on next connection');
        resetSubscriber();
      });
      client.on('close', resetSubscriber);
      client.on('error', (err) => {
        logger.warn({ err }, 'Tracking Redis subscriber error');
      });

      await client.connect();
      await client.psubscribe(TRACKING_CHANNEL_PATTERN);
      subscriberClient = client;
      subscriberReady = true;
      logger.info({ pattern: TRACKING_CHANNEL_PATTERN }, 'Tracking Redis subscriber ready');
      return client;
    })();

    try {
      return await subscribePromise;
    } catch (err) {
      subscribePromise = null;
      subscriberReady = false;
      throw err;
    }
  }

  async function publishEvent(orderId, event, data, options = {}) {
    const id = options.id ?? `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const envelope = {
      id,
      event,
      data: {
        ...data,
        publishedAt: new Date().toISOString(),
      },
    };

    let deliveredViaRedis = false;
    try {
      const publisher = getPublisherClient();
      await publisher.publish(getTrackingChannel(String(orderId)), JSON.stringify(envelope));
      deliveredViaRedis = subscriberReady;
    } catch (err) {
      // Never fail core order/dispatch/location mutations if tracking broadcast fails.
      logger.warn({ err, orderId: String(orderId), event }, 'Failed to publish tracking event');
    }

    // Fallback to in-process broadcast if Redis Pub/Sub publish failed or subscriber is down.
    if (!deliveredViaRedis) {
      broadcastLocal(String(orderId), envelope);
    }

    return envelope;
  }

  function addSubscriber({ orderId, res, req, lastEventId = null }) {
    const key = String(orderId);
    if (!rooms.has(key)) {
      rooms.set(key, new Set());
    }

    const client = {
      orderId: key,
      closed: false,
      lastEventId,
      heartbeatTimer: null,
      write(chunk) {
        if (!this.closed && !res.writableEnded && !res.destroyed) {
          res.write(chunk);
        }
      },
      sendEvent(event, data, id) {
        const eventId = id ?? `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        this.write(formatSseEvent({ id: eventId, event, data }));
      },
      cleanup() {
        if (this.closed) {
          return;
        }
        this.closed = true;
        if (this.heartbeatTimer) {
          clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        const room = rooms.get(key);
        if (room) {
          room.delete(this);
          if (room.size === 0) {
            rooms.delete(key);
          }
        }
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      },
    };

    rooms.get(key).add(client);

    // Disable idle socket timeouts and Nagle buffering for long-lived SSE connections.
    req.socket?.setTimeout?.(0);
    res.socket?.setKeepAlive?.(true, 15_000);
    res.socket?.setNoDelay?.(true);

    // Standard SSE headers (prevent proxy buffering, caching, and compression transforms).
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    client.write(`retry: ${retryMs}\n\n`);

    client.heartbeatTimer = setInterval(() => {
      client.write(`: heartbeat ${Date.now()}\n\n`);
    }, heartbeatIntervalMs);
    if (typeof client.heartbeatTimer.unref === 'function') {
      client.heartbeatTimer.unref();
    }

    req.on('close', () => client.cleanup());
    res.on('close', () => client.cleanup());
    res.on('error', () => client.cleanup());

    return client;
  }

  function getSubscriberCount(orderId) {
    if (orderId !== undefined) {
      return rooms.get(String(orderId))?.size ?? 0;
    }
    let total = 0;
    for (const set of rooms.values()) {
      total += set.size;
    }
    return total;
  }

  async function shutdown() {
    for (const room of [...rooms.values()]) {
      for (const client of [...room]) {
        client.cleanup();
      }
    }
    rooms.clear();

    if (subscriberClient) {
      const client = subscriberClient;
      subscriberClient = null;
      subscriberReady = false;
      subscribePromise = null;
      await client.punsubscribe(TRACKING_CHANNEL_PATTERN).catch(() => {});
      await client.quit().catch(() => client.disconnect());
    }
  }

  return {
    ensureRedisSubscriber,
    publishEvent,
    broadcastLocal,
    addSubscriber,
    getSubscriberCount,
    shutdown,
  };
}

export const trackingGateway = createTrackingGateway();
