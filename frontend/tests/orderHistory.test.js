import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrdersListParams,
  computeOrderMetrics,
  normalizeOrdersPage,
} from '../src/utils/orderHistory.js';

test('buildOrdersListParams clamps page/limit and omits status when ALL', () => {
  assert.deepEqual(buildOrdersListParams({ page: 0, limit: 100, status: 'ALL' }), {
    page: 1,
    limit: 50,
  });
  assert.deepEqual(buildOrdersListParams({ page: 2, limit: 10, status: 'DELIVERED' }), {
    page: 2,
    limit: 10,
    status: 'DELIVERED',
  });
});

test('normalizeOrdersPage provides safe defaults for empty or partial responses', () => {
  assert.deepEqual(normalizeOrdersPage(null, { fallbackPage: 2, fallbackLimit: 10 }), {
    orders: [],
    pagination: { page: 2, limit: 10, total: 0, totalPages: 1 },
  });

  const sample = [{ id: 'ord_1', status: 'PLACED', total: 100 }];
  assert.deepEqual(
    normalizeOrdersPage({
      orders: sample,
      pagination: { page: 1, limit: 20, total: 25, totalPages: 2 },
    }),
    {
      orders: sample,
      pagination: { page: 1, limit: 20, total: 25, totalPages: 2 },
    }
  );
});

test('computeOrderMetrics computes status buckets accurately from real orders', () => {
  const sample = [
    { status: 'PLACED' },
    { status: 'ACCEPTED' },
    { status: 'READY' },
    { status: 'PICKED_UP' },
    { status: 'DELIVERED' },
    { status: 'CANCELLED' },
  ];

  assert.deepEqual(computeOrderMetrics(sample, 42), {
    total: 42,
    pending: 1,
    active: 3,
    completed: 1,
    cancelled: 1,
  });
});
