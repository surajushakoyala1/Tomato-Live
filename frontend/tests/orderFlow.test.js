import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCreatedOrder, resolveApiBaseUrl } from '../src/utils/apiConfig.js';

test('resolveApiBaseUrl trims trailing slashes for production Render URL', () => {
  const result = resolveApiBaseUrl('https://tomato-live-api-qed2.onrender.com///', {
    isProd: true,
  });
  assert.deepEqual(result, {
    baseUrl: 'https://tomato-live-api-qed2.onrender.com',
    isMissingInProd: false,
  });
});

test('resolveApiBaseUrl refuses silent localhost fallback in production', () => {
  const result = resolveApiBaseUrl('', { isProd: true });
  assert.deepEqual(result, {
    baseUrl: '',
    isMissingInProd: true,
  });
});

test('resolveApiBaseUrl defaults to localhost:5000 only outside production', () => {
  const result = resolveApiBaseUrl(undefined, { isProd: false });
  assert.deepEqual(result, {
    baseUrl: 'http://localhost:5000',
    isMissingInProd: false,
  });
});

test('extractCreatedOrder parses raw order JSON and x-idempotent-replay header', () => {
  const parsed = extractCreatedOrder({
    data: { id: '676c1234abcd5678ef900001', status: 'PLACED', total: 498 },
    headers: { 'x-idempotent-replay': 'true' },
  });
  assert.equal(parsed.order.id, '676c1234abcd5678ef900001');
  assert.equal(parsed.order.status, 'PLACED');
  assert.equal(parsed.order.total, 498);
  assert.equal(parsed.replayed, true);
});

test('extractCreatedOrder supports header getter and rejects payloads without id', () => {
  const parsed = extractCreatedOrder({
    data: { id: '676c1234abcd5678ef900002', status: 'PLACED', total: 120 },
    headers: {
      get: (name) => (name === 'x-idempotent-replay' ? 'false' : null),
    },
  });
  assert.equal(parsed.order.id, '676c1234abcd5678ef900002');
  assert.equal(parsed.replayed, false);

  assert.throws(
    () => extractCreatedOrder({ data: { status: 'PLACED' }, headers: {} }),
    /without an order ID/
  );
});
