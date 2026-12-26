import {
  ETA_DEFAULT_ROAD_FACTOR,
  ETA_DEFAULT_SPEED_KMH,
  ETA_MAX_VALID_SPEED_KMH,
  ETA_MIN_VALID_SPEED_KMH,
} from './tracking.constants.js';

const EARTH_RADIUS_KM = 6371;

export function calculateHaversineKm(from, to) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2;

  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function roundToTwo(value) {
  return Math.round(value * 100) / 100;
}

function resolveSpeedKmh(reportedSpeedKmh, fallbackSpeedKmh = ETA_DEFAULT_SPEED_KMH) {
  if (typeof reportedSpeedKmh !== 'number' || !Number.isFinite(reportedSpeedKmh)) {
    return fallbackSpeedKmh;
  }
  if (reportedSpeedKmh < ETA_MIN_VALID_SPEED_KMH) {
    return fallbackSpeedKmh;
  }
  return Math.min(reportedSpeedKmh, ETA_MAX_VALID_SPEED_KMH);
}

/**
 * Default approximate ETA provider using Haversine distance multiplied by an urban road-circuity
 * factor. Swap this provider with a routing API adapter (Google Routes, OSRM, Mapbox) later.
 */
export function createHaversineEtaProvider({
  roadFactor = ETA_DEFAULT_ROAD_FACTOR,
  defaultSpeedKmh = ETA_DEFAULT_SPEED_KMH,
} = {}) {
  return {
    name: 'haversine_approximation',
    async estimate({ from, to, speedKmh }) {
      const straightLineDistanceKm = calculateHaversineKm(from, to);
      const estimatedDistanceKm = straightLineDistanceKm * roadFactor;
      const effectiveSpeedKmh = resolveSpeedKmh(speedKmh, defaultSpeedKmh);
      const hours = estimatedDistanceKm / effectiveSpeedKmh;
      const etaMinutes = Math.max(1, Math.ceil(hours * 60));

      return {
        etaMinutes,
        straightLineDistanceKm: roundToTwo(straightLineDistanceKm),
        estimatedDistanceKm: roundToTwo(estimatedDistanceKm),
        roadFactor,
        speedKmh: roundToTwo(effectiveSpeedKmh),
        method: 'haversine_approximation',
        approximate: true,
      };
    },
  };
}

export function createEtaService({ provider = createHaversineEtaProvider() } = {}) {
  async function estimateEta({ from, to, speedKmh }) {
    if (
      !from ||
      !to ||
      typeof from.lat !== 'number' ||
      typeof from.lng !== 'number' ||
      typeof to.lat !== 'number' ||
      typeof to.lng !== 'number'
    ) {
      return null;
    }

    return provider.estimate({ from, to, speedKmh });
  }

  return {
    estimateEta,
    providerName: provider.name ?? 'custom',
  };
}

export const etaService = createEtaService();
