export function resolveApiBaseUrl(rawUrl, { isProd = false } = {}) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim().replace(/\/+$/, '') : '';
  if (trimmed) {
    return { baseUrl: trimmed, isMissingInProd: false };
  }
  if (isProd) {
    return { baseUrl: '', isMissingInProd: true };
  }
  return { baseUrl: 'http://localhost:5000', isMissingInProd: false };
}

export function extractCreatedOrder(response) {
  const data = response?.data;
  const order = data?.id ? data : data?.data?.id ? data.data : null;

  if (!order?.id) {
    throw new Error('Backend returned an unexpected order response without an order ID.');
  }

  const headerVal =
    response?.headers?.['x-idempotent-replay'] ??
    (typeof response?.headers?.get === 'function'
      ? response.headers.get('x-idempotent-replay')
      : undefined);

  return {
    order,
    replayed: String(headerVal).toLowerCase() === 'true',
  };
}
