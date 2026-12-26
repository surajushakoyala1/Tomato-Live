import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRestaurantOrdersParams,
  formatItemsList,
  getRestaurantOrderActions,
  getStatusCount,
} from '../src/utils/restaurantOrders.js';

test('buildRestaurantOrdersParams omits status when ALL and includes status otherwise', () => {
  assert.deepEqual(buildRestaurantOrdersParams({ page: 1, limit: 10, status: 'ALL' }), {
    page: 1,
    limit: 10,
  });
  assert.deepEqual(buildRestaurantOrdersParams({ page: 2, limit: 20, status: 'PLACED' }), {
    page: 2,
    limit: 20,
    status: 'PLACED',
  });
});

test('getRestaurantOrderActions disables Accept for unpaid PLACED orders', () => {
  const actions = getRestaurantOrderActions({ status: 'PLACED', paymentStatus: 'PENDING' });
  const accept = actions.find((a) => a.status === 'ACCEPTED');
  const cancel = actions.find((a) => a.status === 'CANCELLED');

  assert.equal(accept.disabled, true);
  assert.ok(accept.hint);
  assert.equal(cancel.requiresConfirm, true);
});

test('getRestaurantOrderActions enables Accept for PAID PLACED orders and Mark Ready for ACCEPTED', () => {
  const placedPaid = getRestaurantOrderActions({ status: 'PLACED', paymentStatus: 'PAID' });
  assert.equal(placedPaid.find((a) => a.status === 'ACCEPTED').disabled, false);

  const accepted = getRestaurantOrderActions({ status: 'ACCEPTED', paymentStatus: 'PAID' });
  assert.deepEqual(
    accepted.map((a) => a.status),
    ['READY', 'CANCELLED']
  );

  assert.deepEqual(getRestaurantOrderActions({ status: 'READY', paymentStatus: 'PAID' }), []);
  assert.deepEqual(getRestaurantOrderActions({ status: 'PICKED_UP', paymentStatus: 'PAID' }), []);
  assert.deepEqual(getRestaurantOrderActions({ status: 'DELIVERED', paymentStatus: 'PAID' }), []);
  assert.deepEqual(getRestaurantOrderActions({ status: 'CANCELLED', paymentStatus: 'PAID' }), []);
});

test('formatItemsList and getStatusCount format order summaries accurately', () => {
  assert.equal(
    formatItemsList([
      { quantity: 2, name: 'Hyderabadi Biryani' },
      { quantity: 1, name: 'Irani Chai' },
    ]),
    '2× Hyderabadi Biryani, 1× Irani Chai'
  );
  assert.equal(formatItemsList([]), 'No items');

  const counts = { PLACED: 2, ACCEPTED: 1, READY: 3, PICKED_UP: 0, DELIVERED: 4, CANCELLED: 1 };
  assert.equal(getStatusCount(counts, 'ALL'), 11);
  assert.equal(getStatusCount(counts, 'PLACED'), 2);
  assert.equal(getStatusCount(counts, 'PICKED_UP'), 0);
});
