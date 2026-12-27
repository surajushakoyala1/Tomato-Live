import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bot, Clock, Navigation, Radio, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { orderService } from '../../services/orderService';
import { useOrderTracking } from '../../hooks/useOrderTracking';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { getConnectionDisplay, isFreshRiderLocation } from '../../utils/trackingState';
import { formatDateTime, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button } from '../../components/common/Button';
import { OrderStepper } from '../../components/orders/OrderStepper';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';
import { DeliveryMap } from '../../components/maps/LazyDeliveryMap';

const CONN_STYLES = {
  connected: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  connecting: 'bg-sky-50 text-sky-700 ring-sky-200',
  reconnecting: 'bg-saffron-50 text-saffron-700 ring-saffron-200',
  error: 'bg-rose-50 text-rose-700 ring-rose-200',
  idle: 'bg-cream-200/70 text-ink-600 ring-cream-200',
};

export function LiveTrackingPage() {
  const { orderId: paramOrderId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orderIds, addOrder } = useSessionOrders();
  const [selectedOrderId, setSelectedOrderId] = useState(paramOrderId || '');

  useEffect(() => {
    if (paramOrderId) {
      setSelectedOrderId(paramOrderId);
    }
  }, [paramOrderId]);

  const { data: order, error: orderError } = useQuery({
    queryKey: ['order', selectedOrderId],
    queryFn: ({ signal }) => orderService.getOrderById(selectedOrderId, { signal }),
    enabled: Boolean(selectedOrderId),
    retry: 1,
  });

  const tracking = useOrderTracking(selectedOrderId, {
    enabled: Boolean(selectedOrderId),
    onEvent: (evt) => {
      if (evt.event === 'order.status') {
        queryClient.invalidateQueries({ queryKey: ['order', selectedOrderId] });
        toast.info(`Order status: ${evt.data?.status}`);
      } else if (evt.event === 'rider.assigned') {
        queryClient.invalidateQueries({ queryKey: ['order', selectedOrderId] });
        toast.success('Delivery rider assigned!');
      }
    },
  });

  const handleLookup = async (id) => {
    setSelectedOrderId(id);
    addOrder(id);
    navigate(`/tracking/${encodeURIComponent(id)}`);
  };

  const conn = getConnectionDisplay(tracking.connectionState, {
    isTerminal: tracking.isTerminal,
  });

  const liveStatus = tracking.statusEvent?.status || order?.status;
  const liveRiderId = tracking.assignedEvent?.riderId || order?.riderId;
  const riderLocIsFresh = isFreshRiderLocation(tracking.locationEvent);
  const liveLocation = tracking.locationEvent
    ? {
        lat: tracking.locationEvent.lat,
        lng: tracking.locationEvent.lng,
        etaMinutes: tracking.etaEvent?.etaMinutes ?? tracking.locationEvent.etaMinutes,
      }
    : null;
  const liveEta = riderLocIsFresh ? tracking.etaEvent : null;
  const displayEta = riderLocIsFresh
    ? (tracking.etaEvent?.etaMinutes ?? tracking.locationEvent?.etaMinutes)
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
            Real-time telemetry
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Live Order Tracking
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Authenticated fetch-based SSE stream (JWT sent via header, never in URL query params).
          </p>
        </div>

        {selectedOrderId ? (
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 ring-inset ${CONN_STYLES[conn.tone] || CONN_STYLES.idle}`}
            >
              {conn.tone === 'connected' ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              {conn.label}
              {tracking.connectionState === 'reconnecting' && tracking.reconnectAttempt > 0
                ? ` (attempt ${tracking.reconnectAttempt})`
                : ''}
            </span>
            {tracking.connectionState === 'disconnected' && !tracking.isTerminal ? (
              <Button variant="secondary" size="sm" onClick={tracking.reconnect}>
                <RefreshCw className="h-3.5 w-3.5" /> Reconnect
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <OrderLookupCard
        title="Track Order by ID"
        subtitle="Connects to GET /api/orders/:id/track (owning Customer or Admin)."
        onLookup={handleLookup}
      />

      {orderIds.length > 0 && !selectedOrderId ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-ink-500">Session orders:</span>
          {orderIds.slice(0, 6).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => handleLookup(id)}
              className="rounded-full border border-cream-200 bg-white px-3 py-1 font-mono text-ink-700 shadow-sm transition hover:border-tomato-400 hover:text-tomato-600"
            >
              {shortId(id)}
            </button>
          ))}
        </div>
      ) : null}

      {orderError ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {getErrorMessage(orderError)}
        </div>
      ) : null}

      {tracking.error ? (
        <div className="rounded-2xl border border-saffron-200 bg-saffron-50 p-4 text-sm text-saffron-700">
          {tracking.error}
        </div>
      ) : null}

      {selectedOrderId ? (
        <>
          <Card>
            <CardHeader
              title={`Order ${shortId(selectedOrderId)}`}
              subtitle={
                tracking.isTerminal
                  ? 'Order complete — live tracking stream closed.'
                  : tracking.lastHeartbeatAt
                    ? `Last heartbeat: ${formatDateTime(tracking.lastHeartbeatAt)}`
                    : conn.subtitle
              }
              action={
                <div className="flex flex-wrap items-center gap-2">
                  {liveStatus ? <StatusBadge status={liveStatus} /> : null}
                  <Link to={`/support?orderId=${encodeURIComponent(selectedOrderId)}`}>
                    <Button variant="secondary" size="sm">
                      <Bot className="h-3.5 w-3.5" /> AI Support
                    </Button>
                  </Link>
                </div>
              }
            />
            <CardBody>
              {liveStatus ? (
                <OrderStepper status={liveStatus} />
              ) : tracking.connectionState === 'disconnected' || orderError ? (
                <p className="text-sm text-rose-600">
                  Unable to load live order status. Verify the Order ID and your account access.
                </p>
              ) : (
                <p className="text-sm text-ink-500">Connecting to live order stream…</p>
              )}
            </CardBody>
          </Card>

          <div className="grid gap-6 lg:grid-cols-5">
            <div className="space-y-4 lg:col-span-3">
              <Card>
                <CardHeader
                  title="Live Delivery Map"
                  subtitle={
                    liveLocation
                      ? riderLocIsFresh
                        ? 'OpenStreetMap tiles showing fresh rider GPS coordinates.'
                        : 'Showing last known rider coordinates (rider offline or update >60s old).'
                      : 'OpenStreetMap tiles awaiting live rider GPS coordinates.'
                  }
                />
                <CardBody>
                  <DeliveryMap
                    deliveryLocation={order?.deliveryLocation}
                    riderLocation={liveLocation}
                    heightClass="h-[400px]"
                    emptyMessage="Waiting for order destination or live rider GPS coordinates…"
                  />
                </CardBody>
              </Card>
            </div>

            <div className="space-y-4 lg:col-span-2">
              {/* Warm ETA highlight card */}
              <div className="rounded-2xl bg-gradient-to-br from-ink-900 to-ink-800 p-5 text-white shadow-elevated">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-cream-200">
                      <Clock className="h-3.5 w-3.5 text-saffron-400" /> Approx. ETA
                    </p>
                    <p className="mt-1.5 font-display text-3xl font-extrabold tracking-tight">
                      {displayEta ? `${displayEta} min` : 'Unavailable'}
                    </p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-saffron-400">
                    <Navigation className="h-5 w-5" />
                  </div>
                </div>
                <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3 text-xs text-cream-200">
                  <div className="flex items-center justify-between">
                    <span>Assigned Rider</span>
                    <span className="font-mono font-semibold text-white">
                      {liveRiderId ? shortId(liveRiderId) : 'Not assigned'}
                    </span>
                  </div>
                  {liveLocation ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span>{riderLocIsFresh ? 'Rider GPS (Live)' : 'Last Known GPS'}</span>
                        <span className="font-mono text-white">
                          {liveLocation.lat.toFixed(4)}, {liveLocation.lng.toFixed(4)}
                        </span>
                      </div>
                      {tracking.locationEvent?.updatedAt ? (
                        <div className="flex items-center justify-between text-[11px] text-cream-200/80">
                          <span>Updated</span>
                          <span>{formatDateTime(tracking.locationEvent.updatedAt)}</span>
                        </div>
                      ) : null}
                      {!riderLocIsFresh ? (
                        <p className="pt-1 text-[11px] text-saffron-300">
                          Location is stale or rider is offline — ETA paused until a fresh GPS ping
                          arrives.
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-[11px] text-cream-200/80">
                      No live rider GPS received yet.
                    </p>
                  )}
                </div>
              </div>

              {liveEta ? (
                <Card>
                  <CardBody className="space-y-1.5 text-xs text-ink-600">
                    <p className="font-semibold text-ink-900">ETA Calculation Details</p>
                    <p>
                      <strong>Method:</strong> {liveEta.method} (approximate)
                    </p>
                    <p>
                      Est. distance: <strong>{liveEta.estimatedDistanceKm} km</strong> (straight
                      line: {liveEta.straightLineDistanceKm} km × {liveEta.roadFactor})
                    </p>
                    <p>Speed used: {liveEta.speedKmh} km/h</p>
                  </CardBody>
                </Card>
              ) : null}

              <Card>
                <CardHeader
                  title={`Event Stream (${tracking.timeline.length})`}
                  subtitle="Live SSE frames received on this connection."
                />
                <CardBody className="max-h-[260px] overflow-y-auto p-0">
                  {tracking.timeline.length === 0 ? (
                    <p className="p-5 text-xs text-ink-500">
                      {tracking.connectionState === 'disconnected' || orderError
                        ? 'Stream disconnected — no events received.'
                        : 'Waiting for SSE events…'}
                    </p>
                  ) : (
                    <ul className="divide-y divide-cream-100">
                      {tracking.timeline.map((item) => (
                        <li key={item.id} className="px-4 py-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-ink-900">
                              <Radio className="h-3 w-3 text-tomato-500" />
                              {item.event}
                            </span>
                            <span className="text-[10px] text-ink-400">
                              {formatDateTime(item.receivedAt)}
                            </span>
                          </div>
                          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[10px] text-ink-500">
                            {JSON.stringify(item.data)}
                          </pre>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardBody>
              </Card>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
