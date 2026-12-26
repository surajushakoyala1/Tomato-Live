const STATUS = Object.freeze({
  PLACED: 'PLACED',
  ACCEPTED: 'ACCEPTED',
  READY: 'READY',
  CANCELLED: 'CANCELLED',
});

const PAYMENT = Object.freeze({
  PAID: 'PAID',
});

export function buildRestaurantOrdersParams({ page = 1, limit = 10, status = 'ALL' } = {}) {
  const params = { page, limit };
  if (status && status !== 'ALL') {
    params.status = status;
  }
  return params;
}

/**
 * Returns only the legal restaurant-side transitions for an order.
 * Mirrors src/modules/orders/orderStateMachine.js without bypassing backend enforcement.
 */
export function getRestaurantOrderActions(order) {
  if (!order) return [];
  const actions = [];
  const isPaid = order.paymentStatus === PAYMENT.PAID;

  if (order.status === STATUS.PLACED) {
    actions.push({
      status: STATUS.ACCEPTED,
      label: 'Accept Order',
      variant: 'primary',
      disabled: !isPaid,
      hint: !isPaid ? 'Awaiting payment confirmation before acceptance.' : null,
    });
    actions.push({
      status: STATUS.CANCELLED,
      label: 'Cancel',
      variant: 'danger',
      disabled: false,
      requiresConfirm: true,
    });
  } else if (order.status === STATUS.ACCEPTED) {
    actions.push({
      status: STATUS.READY,
      label: 'Mark Ready',
      variant: 'primary',
      disabled: false,
    });
    actions.push({
      status: STATUS.CANCELLED,
      label: 'Cancel',
      variant: 'danger',
      disabled: false,
      requiresConfirm: true,
    });
  }

  return actions;
}

export function formatItemsList(items = []) {
  if (!Array.isArray(items) || items.length === 0) {
    return 'No items';
  }
  return items.map((item) => `${item.quantity}× ${item.name}`).join(', ');
}

export function getStatusCount(counts, key) {
  if (!counts) return 0;
  if (key === 'ALL') {
    return Object.values(counts).reduce((sum, n) => sum + (Number(n) || 0), 0);
  }
  return Number(counts[key]) || 0;
}
