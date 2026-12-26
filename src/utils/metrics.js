function percentile(sorted, p) {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, index)] * 100) / 100;
}

export function createMetricsCollector({ maxSamples = 5000 } = {}) {
  const counters = new Map();
  const histograms = new Map();

  function increment(name, by = 1) {
    counters.set(name, (counters.get(name) ?? 0) + by);
  }

  function recordLatency(name, durationMs) {
    if (!Number.isFinite(durationMs) || durationMs < 0) {
      return;
    }
    if (!histograms.has(name)) {
      histograms.set(name, []);
    }
    const samples = histograms.get(name);
    if (samples.length >= maxSamples) {
      samples.shift();
    }
    samples.push(durationMs);
  }

  function getLatencyStats(name) {
    const raw = histograms.get(name) ?? [];
    if (raw.length === 0) {
      return { count: 0, min: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
    }
    const sorted = [...raw].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);

    return {
      count: sorted.length,
      min: Math.round(sorted[0] * 100) / 100,
      avg: Math.round((sum / sorted.length) * 100) / 100,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
      p99: percentile(sorted, 99),
      max: Math.round(sorted[sorted.length - 1] * 100) / 100,
    };
  }

  function snapshot() {
    const counterObj = Object.fromEntries(counters.entries());
    const latencyObj = {};
    for (const key of histograms.keys()) {
      latencyObj[key] = getLatencyStats(key);
    }
    return {
      counters: counterObj,
      latenciesMs: latencyObj,
    };
  }

  function reset() {
    counters.clear();
    histograms.clear();
  }

  return {
    increment,
    recordLatency,
    getLatencyStats,
    snapshot,
    reset,
  };
}

export const metrics = createMetricsCollector();
