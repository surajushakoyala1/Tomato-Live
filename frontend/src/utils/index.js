export function formatCurrency(amount) {
  if (typeof amount !== 'number' || Number.isNaN(amount)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatRelativeTime(value) {
  if (!value) return '—';
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms)) return '—';
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

export function shortId(id) {
  if (!id || typeof id !== 'string') return '—';
  return id.length > 10 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
}

export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tl-${crypto.randomUUID()}`;
  }
  return `tl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  if (typeof error === 'string') return error;
  const data = error.response?.data;
  if (data?.message) {
    if (Array.isArray(data.details) && data.details.length > 0) {
      const firstDetail = data.details[0];
      if (firstDetail?.message) {
        return `${data.message}: ${firstDetail.field ? `${firstDetail.field} — ` : ''}${firstDetail.message}`;
      }
    }
    return data.message;
  }
  if (error.message === 'Network Error') {
    return 'Cannot reach the Tomato Live backend API. Ensure the server is running.';
  }
  return error.message || fallback;
}

export function getErrorCode(error) {
  return error?.response?.data?.code || null;
}

export function cn(...classes) {
  return classes.filter(Boolean).join(' ');
}
