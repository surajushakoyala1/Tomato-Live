export function buildOrdersListParams({ page = 1, limit = 20, status = 'ALL' } = {}) {
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit) || 20)));
  const params = { page: safePage, limit: safeLimit };

  if (status && status !== 'ALL') {
    params.status = status;
  }

  return params;
}

export function normalizeOrdersPage(data, { fallbackPage = 1, fallbackLimit = 20 } = {}) {
  const orders = Array.isArray(data?.orders) ? data.orders : [];
  const pagination = {
    page: Number(data?.pagination?.page) || fallbackPage,
    limit: Number(data?.pagination?.limit) || fallbackLimit,
    total: Number(data?.pagination?.total) || 0,
    totalPages: Math.max(1, Number(data?.pagination?.totalPages) || 1),
  };

  return { orders, pagination };
}

export function computeOrderMetrics(orders = [], totalCount) {
  const counts = {
    total: typeof totalCount === 'number' ? totalCount : orders.length,
    pending: 0,
    active: 0,
    completed: 0,
    cancelled: 0,
  };

  for (const order of orders) {
    if (order.status === 'PLACED') counts.pending += 1;
    if (
      order.status === 'ACCEPTED' ||
      order.status === 'READY' ||
      order.status === 'PICKED_UP'
    ) {
      counts.active += 1;
    }
    if (order.status === 'DELIVERED') counts.completed += 1;
    if (order.status === 'CANCELLED') counts.cancelled += 1;
  }

  return counts;
}
