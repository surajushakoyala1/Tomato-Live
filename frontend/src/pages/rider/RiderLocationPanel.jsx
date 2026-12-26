import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { MapPin, Navigation, Radio, Square } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { riderService } from '../../services/riderService';
import { RIDER_LOCATION_INTERVAL_MS } from '../../constants';
import { formatDateTime, getErrorMessage } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DeliveryMap } from '../../components/maps/LazyDeliveryMap';

export function RiderLocationPanel() {
  const { user } = useAuth();
  const [sharing, setSharing] = useState(false);
  const [permissionState, setPermissionState] = useState('prompt');
  const [lastLocation, setLastLocation] = useState(null);
  const [lastSentAt, setLastSentAt] = useState(null);
  const [lastError, setLastError] = useState(null);
  const [pingCount, setPingCount] = useState(0);

  const intervalRef = useRef(null);
  const mountedRef = useRef(true);

  const stopSharing = useCallback((silent = false) => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setSharing(false);
    if (!silent) {
      toast.info('Live location sharing stopped. Rider will auto-mark OFFLINE after 60s.');
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, []);

  const sendCurrentPosition = useCallback(async () => {
    if (!user?.id || !navigator.geolocation) return;

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (!mountedRef.current) {
            resolve();
            return;
          }
          setPermissionState('granted');
          setLastError(null);

          const payload = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            ...(typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
              ? { heading: Math.max(0, Math.min(360, pos.coords.heading)) }
              : {}),
            ...(typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed)
              ? { speed: Math.max(0, Math.min(250, pos.coords.speed * 3.6)) }
              : {}),
          };

          try {
            const res = await riderService.updateLocation(user.id, payload);
            if (mountedRef.current) {
              setLastLocation(res);
              setLastSentAt(res.lastSeen || new Date().toISOString());
              setPingCount((c) => c + 1);
            }
          } catch (error) {
            if (mountedRef.current) {
              setLastError(getErrorMessage(error, 'Failed sending GPS update to backend'));
            }
          }
          resolve();
        },
        (geoError) => {
          if (mountedRef.current) {
            setPermissionState(geoError.code === geoError.PERMISSION_DENIED ? 'denied' : 'error');
            setLastError(geoError.message || 'Browser geolocation denied or unavailable.');
            if (geoError.code === geoError.PERMISSION_DENIED) {
              stopSharing(true);
            }
          }
          resolve();
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 2000 }
      );
    });
  }, [user?.id, stopSharing]);

  const startSharing = async () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by this browser.');
      return;
    }
    setSharing(true);
    toast.success('Requesting browser GPS permission…');
    await sendCurrentPosition();
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(sendCurrentPosition, RIDER_LOCATION_INTERVAL_MS);
  };

  return (
    <Card>
      <CardHeader
        title="Live GPS Location Sharing"
        subtitle="Uses explicit browser geolocation permission and posts to Redis GEO every 5 seconds."
        action={<StatusBadge status={sharing ? 'ONLINE' : 'OFFLINE'} dot />}
      />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cream-200 bg-cream-50/80 p-4">
          <div className="space-y-1 text-xs text-ink-600">
            <p className="flex items-center gap-1.5 font-semibold text-ink-900">
              <Radio className={`h-4 w-4 ${sharing ? 'text-emerald-600' : 'text-ink-400'}`} />
              {sharing ? 'Broadcasting real GPS coordinates every 5s' : 'Location sharing paused'}
            </p>
            <p>
              Permission: <strong className="text-ink-900">{permissionState}</strong> • Pings sent:{' '}
              <strong className="text-ink-900">{pingCount}</strong> • Last update:{' '}
              <strong className="text-ink-900">{formatDateTime(lastSentAt)}</strong>
            </p>
          </div>
          {sharing ? (
            <Button variant="danger" size="sm" onClick={() => stopSharing(false)}>
              <Square className="h-3.5 w-3.5" /> Go Offline / Stop
            </Button>
          ) : (
            <Button size="sm" onClick={startSharing}>
              <Navigation className="h-3.5 w-3.5" /> Enable GPS &amp; Go Online
            </Button>
          )}
        </div>

        {lastError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {lastError}
          </div>
        ) : null}

        <DeliveryMap
          riderLocation={lastLocation ? { lat: lastLocation.lat, lng: lastLocation.lng } : null}
          heightClass="h-[280px]"
          emptyMessage="Click 'Enable GPS & Go Online' to share your real device coordinates. Tomato Live never fabricates GPS locations."
        />

        {lastLocation ? (
          <div className="flex flex-wrap items-center gap-4 text-xs text-ink-600">
            <span className="inline-flex items-center gap-1 font-mono font-medium text-ink-800">
              <MapPin className="h-3.5 w-3.5 text-blue-600" />
              {lastLocation.lat.toFixed(6)}, {lastLocation.lng.toFixed(6)}
            </span>
            {lastLocation.speed !== undefined ? (
              <span>Speed: {lastLocation.speed.toFixed(1)} km/h</span>
            ) : null}
            {lastLocation.heading !== undefined ? (
              <span>Heading: {lastLocation.heading.toFixed(0)}°</span>
            ) : null}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
