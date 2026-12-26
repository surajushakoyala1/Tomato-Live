import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../constants';
import { getStoredToken } from '../utils/storage';
import { triggerUnauthorized } from '../services/api';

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
 * reconnection with exponential backoff, and cleans up cleanly on unmount.
 */
export function useOrderTracking(orderId, { enabled = true, onEvent } = {}) {
  const [connectionState, setConnectionState] = useState('idle'); // idle | connecting | connected | reconnecting | error
  const [error, setError] = useState(null);
  const [statusEvent, setStatusEvent] = useState(null);
  const [assignedEvent, setAssignedEvent] = useState(null);
  const [locationEvent, setLocationEvent] = useState(null);
  const [etaEvent, setEtaEvent] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const reconnect = useCallback(() => {
    setReconnectNonce((n) => n + 1);
  }, []);

  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const lastEventIdRef = useRef(null);

  useEffect(() => {
    setStatusEvent(null);
    setAssignedEvent(null);
    setLocationEvent(null);
    setEtaEvent(null);
    setTimeline([]);
    setError(null);
    lastEventIdRef.current = null;
    setReconnectAttempt(0);
  }, [orderId]);

  useEffect(() => {
    if (!enabled || !orderId) {
      setConnectionState('idle');
      return undefined;
    }

    let cancelled = false;
    let abortController = null;
    let retryTimer = null;
    let attempt = 0;

    async function connect() {
      if (cancelled) return;

      const token = getStoredToken();
      if (!token) {
        setConnectionState('error');
        setError('Authentication required to subscribe to live tracking.');
        return;
      }

      abortController = new AbortController();
      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting');
      setError(null);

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
          setConnectionState('error');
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
          // Do not spin-retry permanent auth/access/not-found errors.
          if (response.status === 401 || response.status === 403 || response.status === 404) {
            return;
          }
          throw new Error(errMsg);
        }

        if (!response.body) {
          throw new Error('Streaming response body not supported by this browser.');
        }

        setConnectionState('connected');
        attempt = 0;
        setReconnectAttempt(0);

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;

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
            } else if (parsed.event === 'rider.assigned') {
              setAssignedEvent(parsed.data);
            } else if (parsed.event === 'rider.location') {
              setLocationEvent(parsed.data);
            } else if (parsed.event === 'delivery.eta') {
              setEtaEvent(parsed.data);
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
        }

        if (!cancelled) {
          throw new Error('Tracking stream closed unexpectedly.');
        }
      } catch (err) {
        if (cancelled || err.name === 'AbortError') return;

        attempt += 1;
        setReconnectAttempt(attempt);
        const delayMs = Math.min(15000, 1500 * 2 ** Math.min(attempt - 1, 4));
        setConnectionState('reconnecting');
        setError(err.message || 'Connection lost. Reconnecting…');
        retryTimer = setTimeout(connect, delayMs);
      }
    }

    connect();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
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
    reconnect,
  };
}
