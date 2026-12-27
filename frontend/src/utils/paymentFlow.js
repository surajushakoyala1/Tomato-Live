const ORDER_STATUS_PLACED = 'PLACED';
const PAYMENT_PAID = 'PAID';
const PAYMENT_FAILED = 'FAILED';
const PAYMENT_PENDING = 'PENDING';

/**
 * Pure helper determining whether the authenticated customer can open MOCK_GATEWAY checkout.
 * Backend strictly enforces role, ownership, status, and payment precondition independently.
 */
export function canCustomerPayOrder(order, user) {
  if (!order || !user) return false;
  if (user.role !== 'CUSTOMER') return false;
  if (String(order.customerId) !== String(user.id)) return false;
  if (order.status !== ORDER_STATUS_PLACED) return false;
  return order.paymentStatus === PAYMENT_PENDING || order.paymentStatus === PAYMENT_FAILED;
}

export function getPaymentActionLabel(paymentStatus) {
  return paymentStatus === PAYMENT_FAILED ? 'Retry Payment' : 'Complete Payment';
}

export function classifyPaymentError(error) {
  const status = error?.response?.status ?? error?.status ?? null;
  const code = error?.response?.data?.code ?? error?.code ?? null;
  const message =
    error?.response?.data?.message ?? error?.message ?? 'Unable to process payment request.';

  if (status === 404 && code === 'ROUTE_NOT_FOUND') {
    return {
      kind: 'DEMO_DISABLED',
      code,
      message:
        'Demo mock checkout is disabled on this server (ENABLE_MOCK_PAYMENT_DEMO=false). Payment must be confirmed via an HMAC-signed POST /api/payments/webhook request.',
    };
  }

  if (status === 409 && code === 'PAYMENT_SESSION_EXPIRED') {
    return {
      kind: 'SESSION_EXPIRED',
      code,
      message: 'This payment session has expired. Start a fresh payment session to continue.',
    };
  }

  if (status === 409 && code === 'ORDER_ALREADY_PAID') {
    return {
      kind: 'ALREADY_PAID',
      code,
      message: 'This order has already been paid and is ready for restaurant acceptance.',
    };
  }

  if (status === 409 && code === 'ORDER_NOT_PAYABLE') {
    return {
      kind: 'NOT_PAYABLE',
      code,
      message,
    };
  }

  return {
    kind: 'ERROR',
    code,
    message,
  };
}

export function formatSessionExpiry(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return '—';
  const targetMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(targetMs)) return '—';
  const remainingSec = Math.floor((targetMs - nowMs) / 1000);
  if (remainingSec <= 0) return 'Expired';
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s remaining`;
}

export function isSessionPaid(order, session) {
  return order?.paymentStatus === PAYMENT_PAID || session?.status === 'SUCCEEDED';
}

export function getPostOrderRedirectPath(order) {
  if (!order?.id) return '/customer/orders';
  if (order.status === ORDER_STATUS_PLACED && order.paymentStatus !== PAYMENT_PAID) {
    return `/orders/${order.id}/pay`;
  }
  return `/orders/${order.id}`;
}
