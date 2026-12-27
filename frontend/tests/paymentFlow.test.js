import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCustomerPayOrder,
  classifyPaymentError,
  formatSessionExpiry,
  getPaymentActionLabel,
  getPostOrderRedirectPath,
  isSessionPaid,
} from '../src/utils/paymentFlow.js';

test('canCustomerPayOrder allows only owning CUSTOMER with PLACED + PENDING/FAILED order', () => {
  const customer = { id: 'cust_1', role: 'CUSTOMER' };
  const otherCustomer = { id: 'cust_2', role: 'CUSTOMER' };
  const restaurant = { id: 'cust_1', role: 'RESTAURANT' };

  assert.equal(
    canCustomerPayOrder({ customerId: 'cust_1', status: 'PLACED', paymentStatus: 'PENDING' }, customer),
    true
  );
  assert.equal(
    canCustomerPayOrder({ customerId: 'cust_1', status: 'PLACED', paymentStatus: 'FAILED' }, customer),
    true
  );
  assert.equal(
    canCustomerPayOrder({ customerId: 'cust_1', status: 'PLACED', paymentStatus: 'PAID' }, customer),
    false
  );
  assert.equal(
    canCustomerPayOrder({ customerId: 'cust_1', status: 'CANCELLED', paymentStatus: 'PENDING' }, customer),
    false
  );
  assert.equal(
    canCustomerPayOrder({ customerId: 'cust_1', status: 'PLACED', paymentStatus: 'PENDING' }, otherCustomer),
    false
  );
  assert.equal(
    canCustomerPayOrder({ customerId: 'cust_1', status: 'PLACED', paymentStatus: 'PENDING' }, restaurant),
    false
  );
});

test('getPaymentActionLabel returns Retry Payment for FAILED and Complete Payment otherwise', () => {
  assert.equal(getPaymentActionLabel('FAILED'), 'Retry Payment');
  assert.equal(getPaymentActionLabel('PENDING'), 'Complete Payment');
});

test('classifyPaymentError distinguishes disabled demo flag, expired session, and already paid', () => {
  const disabled = classifyPaymentError({
    response: { status: 404, data: { code: 'ROUTE_NOT_FOUND', message: 'Not found' } },
  });
  assert.equal(disabled.kind, 'DEMO_DISABLED');
  assert.match(disabled.message, /ENABLE_MOCK_PAYMENT_DEMO/);

  const expired = classifyPaymentError({
    response: { status: 409, data: { code: 'PAYMENT_SESSION_EXPIRED', message: 'Expired' } },
  });
  assert.equal(expired.kind, 'SESSION_EXPIRED');

  const paid = classifyPaymentError({
    response: { status: 409, data: { code: 'ORDER_ALREADY_PAID', message: 'Already paid' } },
  });
  assert.equal(paid.kind, 'ALREADY_PAID');

  const generic = classifyPaymentError(new Error('Network down'));
  assert.equal(generic.kind, 'ERROR');
  assert.equal(generic.message, 'Network down');
});

test('formatSessionExpiry and isSessionPaid format checkout states accurately', () => {
  const now = new Date('2026-12-27T00:00:00.000Z').getTime();
  assert.equal(formatSessionExpiry('2026-12-27T00:05:09.000Z', now), '5m 09s remaining');
  assert.equal(formatSessionExpiry('2026-12-26T23:59:59.000Z', now), 'Expired');
  assert.equal(isSessionPaid({ paymentStatus: 'PAID' }, null), true);
  assert.equal(isSessionPaid({ paymentStatus: 'PENDING' }, { status: 'SUCCEEDED' }), true);
  assert.equal(isSessionPaid({ paymentStatus: 'FAILED' }, { status: 'FAILED' }), false);
});

test('getPostOrderRedirectPath routes unpaid PLACED orders straight to /orders/:id/pay', () => {
  assert.equal(
    getPostOrderRedirectPath({ id: 'ord_1', status: 'PLACED', paymentStatus: 'PENDING' }),
    '/orders/ord_1/pay'
  );
  assert.equal(
    getPostOrderRedirectPath({ id: 'ord_2', status: 'PLACED', paymentStatus: 'FAILED' }),
    '/orders/ord_2/pay'
  );
  assert.equal(
    getPostOrderRedirectPath({ id: 'ord_3', status: 'PLACED', paymentStatus: 'PAID' }),
    '/orders/ord_3'
  );
  assert.equal(
    getPostOrderRedirectPath({ id: 'ord_4', status: 'CANCELLED', paymentStatus: 'PENDING' }),
    '/orders/ord_4'
  );
  assert.equal(getPostOrderRedirectPath(null), '/customer/orders');
});
