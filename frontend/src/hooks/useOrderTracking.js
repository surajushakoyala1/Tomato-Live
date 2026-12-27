import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../constants';
import { getStoredToken } from '../utils/storage';
import { triggerUnauthorized } from '../services/api';
import {
  computeReconnectDelayMs,
  HEARTBEAT_TIMEOUT_MS,
  isNewerLocationEvent,
  isTerminalOrderStatus,
  MAX_RECONNECT_ATTEMPTS,
} from '../utils/trackingState';

function parseSseChunk(rawBlock) {
  const lines = rawBlock.split('\n');
  let id = null;
  let event = 'message';
  const dataLines = [];

  for (const line of lines) {
    if (!line || line.startsWith(':') || line.startsWith('retry:')) continue;
    if (line.startsWith('id:')) {
      id = line.slice(3).trim();
    } else if (line.startsWith('event:')) {
      event = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) return null;

  const rawData = dataLines.join('\n');
  try {
    return { id, event, data: JSON.parse(rawData) };
  } catch {
    return { id, event, data: rawData };
  }
}

/**
 * Fetch-based SSE hook that sends Authorization: Bearer <token> in headers
 * (never exposes JWT tokens in URL query parameters), supports Last-Event-ID
 * reconnection with capped exponential backoff, guards against stale GPS frames,
 * monitors heartbeats with a watchdog timer, stops cleanly on terminal order states
 * (DELIVERED/CANCELLED), and cancels readers/timers cleanly on unmount.
 */
export function useOrderTracking(orderId, { enabled = true, onEvent } = {}) {
  const [connectionState, setConnectionState] = useState('disconnected'); // disconnected | connecting | connected | reconnecting
  const [error, setError] = useState(null);
  const [statusEvent, setStatusEvent] = useState(null);
  const [assignedEvent, setAssignedEvent] = useState(null);
  const [locationEvent, setLocationEvent] = useState(null);
  const [etaEvent, setEtaEvent] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [isTerminal, setIsTerminal] = useState(false);

  const reconnect = useCallback(() => {
    setIsTerminal(false);
    setReconnectAttempt(0);
    setError(null);
    setReconnectNonce((n) => n + 1);
  }, []);

  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const lastEventIdRef = useRef(null);
  const terminalRef = useRef(false);

  useEffect(() => {
    setStatusEvent(null);
    setAssignedEvent(null);
    setLocationEvent(null);
    setEtaEvent(null);
    setTimeline([]);
    setLastHeartbeatAt(null);
    setError(null);
    setIsTerminal(false);
    terminalRef.current = false;
    lastEventIdRef.current = null;
    setReconnectAttempt(0);
  }, [orderId]);

  useEffect(() => {
    if (!enabled || !orderId) {
      setConnectionState('disconnected');
      return undefined;
    }

    let cancelled = false;
    let abortController = null;
    let activeReader = null;
    let retryTimer = null;
    let watchdogTimer = null;
    let attempt = 0;

    function clearWatchdog() {
      if (watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    }

    function resetWatchdog() {
      clearWatchdog();
      watchdogTimer = setTimeout(() => {
        if (!cancelled && !terminalRef.current && abortController) {
          abortController.abort(new Error('Heartbeat timeout'));
        }
      }, HEARTBEAT_TIMEOUT_MS);
    }

    function cleanupReader() {
      if (activeReader) {
        const reader = activeReader;
        activeReader = null;
        reader.cancel().catch(() => {});
      }
    }

    async function connect() {
      if (cancelled || terminalRef.current) return;

      const token = getStoredToken();
      if (!token) {
        setConnectionState('disconnected');
        setError('Authentication required to subscribe to live tracking.');
        return;
      }

      abortController = new AbortController();
      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting');

      try {
        const headers = {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        };
        if (lastEventIdRef.current) {
          headers['Last-Event-ID'] = lastEventIdRef.current;
        }

        const response = await fetch(
          `${API_BASE_URL}/api/orders/${encodeURIComponent(orderId)}/track`,
          {
            method: 'GET',
            headers,
            signal: abortController.signal,
          }
        );

        if (!response.ok) {
          let errMsg = `Tracking stream failed (HTTP ${response.status})`;
          let errCode = null;
          try {
            const body = await response.json();
            if (body?.message) errMsg = body.message;
            if (body?.code) errCode = body.code;
          } catch {
            // non-JSON response
          }
          setConnectionState('disconnected');
          setError(errMsg);
          if (
            response.status === 401 &&
            (errCode === 'UNAUTHORIZED' ||
              errCode === 'TOKEN_EXPIRED' ||
              errCode === 'INVALID_TOKEN')
          ) {
            triggerUnauthorized();
            return;
          }
          // Do not retry permanent auth/access/not-found errors.
          if (response.status === 401 || response.status === 403 || response.status === 404) {
            return;
          }
          throw new Error(errMsg);
        }

        if (!response.body) {
          throw new Error('Streaming response body not supported by this browser.');
        }

        setConnectionState('connected');
        setError(null);
        attempt = 0;
        setReconnectAttempt(0);
        resetWatchdog();

        const reader = response.body.getReader();
        activeReader = reader;
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;

          resetWatchdog();
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';

          for (const block of blocks) {
            if (!block.trim()) continue;
            if (block.trim().startsWith(': heartbeat')) {
              setLastHeartbeatAt(new Date().toISOString());
              continue;
            }

            const parsed = parseSseChunk(block);
            if (!parsed) continue;

            if (parsed.id) {
              lastEventIdRef.current = parsed.id;
            }

            if (parsed.event === 'order.status') {
              setStatusEvent(parsed.data);
              if (isTerminalOrderStatus(parsed.data?.status)) {
                terminalRef.current = true;
                setIsTerminal(true);
              }
            } else if (parsed.event === 'rider.assigned') {
              setAssignedEvent(parsed.data);
            } else if (parsed.event === 'rider.location') {
              setLocationEvent((prev) =>
                isNewerLocationEvent(parsed.data, prev) ? parsed.data : prev
              );
            } else if (parsed.event === 'delivery.eta') {
              setEtaEvent((prev) => {
                if (!prev?.updatedAt || !parsed.data?.updatedAt) return parsed.data;
                return new Date(parsed.data.updatedAt).getTime() >=
                  new Date(prev.updatedAt).getTime()
                  ? parsed.data
                  : prev;
              });
            }

            setTimeline((prev) => {
              const entry = {
                id: parsed.id || `${Date.now()}-${Math.random()}`,
                event: parsed.event,
                data: parsed.data,
                receivedAt: new Date().toISOString(),
              };
              if (parsed.id && prev.some((item) => item.id === parsed.id)) {
                return prev;
              }
              return [entry, ...prev].slice(0, 60);
            });

            if (typeof onEventRef.current === 'function') {
              onEventRef.current(parsed);
            }
          }

          if (terminalRef.current) {
            break;
          }
        }

        clearWatchdog();
        cleanupReader();

        if (cancelled) return;

        // Clean exit when order reached a terminal state (DELIVERED/CANCELLED).
        if (terminalRef.current) {
          setConnectionState('disconnected');
          setError(null);
          return;
        }

        throw new Error('Tracking stream closed unexpectedly.');
      } catch (err) {
        clearWatchdog();
        cleanupReader();

        if (cancelled || terminalRef.current) return;

        const isHeartbeatTimeout =
          err?.name === 'AbortError' &&
          abortController?.signal?.reason?.message === 'Heartbeat timeout';
        if (err?.name === 'AbortError' && !isHeartbeatTimeout) return;

        attempt += 1;
        setReconnectAttempt(attempt);

        if (attempt > MAX_RECONNECT_ATTEMPTS) {
          setConnectionState('disconnected');
          setError('Unable to maintain live connection. Click Reconnect to try again.');
          return;
        }

        const delayMs = computeReconnectDelayMs(attempt);
        setConnectionState('reconnecting');
        setError(
          isHeartbeatTimeout
            ? 'Stream heartbeat timed out. Reconnecting…'
            : err?.message || 'Connection lost. Reconnecting…'
        );
        retryTimer = setTimeout(connect, delayMs);
      }
    }

    connect();

    return () => {
      cancelled = true;
      clearWatchdog();
      if (retryTimer) clearTimeout(retryTimer);
      cleanupReader();
      if (abortController) abortController.abort();
    };
  }, [orderId, enabled, reconnectNonce]);

  return {
    connectionState,
    error,
    statusEvent,
    assignedEvent,
    locationEvent,
    etaEvent,
    timeline,
    lastHeartbeatAt,
    reconnectAttempt,
    isTerminal,
    reconnect,
  };
}
