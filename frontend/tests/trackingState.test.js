import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReconnectDelayMs,
  getConnectionDisplay,
  isFreshRiderLocation,
  isNewerLocationEvent,
  isTerminalOrderStatus,
} from '../src/utils/trackingState.js';

test('isTerminalOrderStatus identifies DELIVERED and CANCELLED only', () => {
  assert.equal(isTerminalOrderStatus('DELIVERED'), true);
  assert.equal(isTerminalOrderStatus('CANCELLED'), true);
  assert.equal(isTerminalOrderStatus('PLACED'), false);
  assert.equal(isTerminalOrderStatus('PICKED_UP'), false);
});

test('computeReconnectDelayMs uses capped exponential backoff', () => {
  assert.equal(computeReconnectDelayMs(1), 1500);
  assert.equal(computeReconnectDelayMs(2), 3000);
  assert.equal(computeReconnectDelayMs(3), 6000);
  assert.equal(computeReconnectDelayMs(4), 12000);
  assert.equal(computeReconnectDelayMs(5), 15000);
  assert.equal(computeReconnectDelayMs(10), 15000);
});

test('isNewerLocationEvent rejects stale out-of-order GPS frames and accepts newer ones', () => {
  const current = {
    lat: 17.505,
    lng: 78.41,
    updatedAt: '2026-12-27T10:00:10.000Z',
  };
  const older = {
    lat: 17.493,
    lng: 78.399,
    updatedAt: '2026-12-27T10:00:02.000Z',
  };
  const newer = {
    lat: 17.51,
    lng: 78.415,
    updatedAt: '2026-12-27T10:00:15.000Z',
  };

  assert.equal(isNewerLocationEvent(newer, current), true);
  assert.equal(isNewerLocationEvent(older, current), false);
  assert.equal(isNewerLocationEvent(current, null), true);
  assert.equal(isNewerLocationEvent({ lat: null, lng: 78.4 }, current), false);
});

test('isFreshRiderLocation distinguishes live online GPS from offline or stale coordinates', () => {
  const nowMs = new Date('2026-12-27T10:01:00.000Z').getTime();

  assert.equal(
    isFreshRiderLocation(
      { lat: 17.5, lng: 78.4, isOnline: true, updatedAt: '2026-12-27T10:00:40.000Z' },
      { nowMs }
    ),
    true
  );
  assert.equal(
    isFreshRiderLocation(
      { lat: 17.5, lng: 78.4, isOnline: false, updatedAt: '2026-12-27T10:00:55.000Z' },
      { nowMs }
    ),
    false
  );
  assert.equal(
    isFreshRiderLocation(
      { lat: 17.5, lng: 78.4, isOnline: true, updatedAt: '2026-12-27T09:59:00.000Z' },
      { nowMs }
    ),
    false
  );
  assert.equal(isFreshRiderLocation(null, { nowMs }), false);
});

test('getConnectionDisplay maps internal states to honest Connecting/Live/Reconnecting/Disconnected labels', () => {
  assert.equal(getConnectionDisplay('connecting').label, 'Connecting');
  assert.equal(getConnectionDisplay('connected').label, 'Live');
  assert.equal(getConnectionDisplay('reconnecting').label, 'Reconnecting');
  assert.equal(getConnectionDisplay('disconnected').label, 'Disconnected');
  assert.equal(getConnectionDisplay('connected', { isTerminal: true }).label, 'Disconnected');
  assert.match(getConnectionDisplay('disconnected', { isTerminal: true }).subtitle, /complete/i);
});
