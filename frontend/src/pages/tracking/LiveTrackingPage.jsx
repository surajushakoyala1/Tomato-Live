import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bot, Clock, Radio, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { orderService } from '../../services/orderService';
import { useOrderTracking } from '../../hooks/useOrderTracking';
import { useSessionOrders } from '../../hooks/useSessionOrders';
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
  reconnecting: 'bg-amber-50 text-amber-700 ring-amber-200',
  error: 'bg-rose-50 text-rose-700 ring-rose-200',
  idle: 'bg-slate-100 text-slate-600 ring-slate-200',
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

  const liveStatus = tracking.statusEvent?.status || order?.status;
  const liveRiderId = tracking.assignedEvent?.riderId || order?.riderId;
  const liveLocation = tracking.locationEvent
    ? {
        lat: tracking.locationEvent.lat,
        lng: tracking.locationEvent.lng,
        etaMinutes: tracking.etaEvent?.etaMinutes ?? tracking.locationEvent.etaMinutes,
      }
    : null;
  const liveEta = tracking.etaEvent;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Live Order Tracking</h1>
          <p className="text-sm text-slate-500">
            Authenticated fetch-based SSE stream (JWT sent via header, never in URL query params).
          </p>
        </div>

        {selectedOrderId ? (
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${CONN_STYLES[tracking.connectionState] || CONN_STYLES.idle}`}
            >
              {tracking.connectionState === 'connected' ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              SSE: {tracking.connectionState}
              {tracking.reconnectAttempt > 0 ? ` (retry ${tracking.reconnectAttempt})` : ''}
            </span>
            {tracking.connectionState === 'error' ? (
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
          <span className="font-medium text-slate-500">Session orders:</span>
          {orderIds.slice(0, 6).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => handleLookup(id)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1 font-mono text-slate-700 hover:border-tomato-400 hover:text-tomato-700"
            >
              {shortId(id)}
            </button>
          ))}
        </div>
      ) : null}

      {orderError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {getErrorMessage(orderError)}
        </div>
      ) : null}

      {tracking.error ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {tracking.error}
        </div>
      ) : null}

      {selectedOrderId ? (
        <>
          <Card>
            <CardHeader
              title={`Order ${shortId(selectedOrderId)}`}
              subtitle={
                tracking.lastHeartbeatAt
                  ? `Last SSE heartbeat: ${formatDateTime(tracking.lastHeartbeatAt)}`
                  : 'Waiting for stream heartbeat (every 15s)'
              }
              action={
                <div className="flex items-center gap-2">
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
              ) : tracking.connectionState === 'error' || orderError ? (
                <p className="text-sm text-rose-600">
                  Unable to load live order status. Verify the Order ID and your account access.
                </p>
              ) : (
                <p className="text-sm text-slate-500">Connecting to live order stream…</p>
              )}
            </CardBody>
          </Card>

          <div className="grid gap-6 lg:grid-cols-5">
            <div className="space-y-4 lg:col-span-3">
              <Card>
                <CardHeader
                  title="Live Delivery Map"
                  subtitle="OpenStreetMap tiles with real-time rider updates."
                />
                <CardBody>
                  <DeliveryMap
                    deliveryLocation={order?.deliveryLocation}
                    riderLocation={liveLocation}
                    heightClass="h-[380px]"
                    emptyMessage="Waiting for order destination or live rider GPS coordinates…"
                  />
                </CardBody>
              </Card>
            </div>

            <div className="space-y-4 lg:col-span-2">
              <Card>
                <CardHeader title="Live Telemetry & ETA" />
                <CardBody className="space-y-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Assigned Rider</span>
                    <span className="font-mono text-xs font-semibold text-slate-800">
                      {liveRiderId ? shortId(liveRiderId) : 'Not assigned'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <Clock className="h-3.5 w-3.5" /> Approx. ETA
                    </span>
                    <span className="text-base font-bold text-tomato-700">
                      {liveEta?.etaMinutes
                        ? `${liveEta.etaMinutes} min`
                        : tracking.locationEvent?.etaMinutes
                          ? `${tracking.locationEvent.etaMinutes} min`
                          : 'Unavailable'}
                    </span>
                  </div>
                  {liveEta ? (
                    <div className="rounded-lg bg-slate-50 p-3 text-[11px] text-slate-600 ring-1 ring-slate-200">
                      <p>
                        <strong>Method:</strong> {liveEta.method} (approximate)
                      </p>
                      <p>
                        Est. distance: <strong>{liveEta.estimatedDistanceKm} km</strong> (straight
                        line: {liveEta.straightLineDistanceKm} km × {liveEta.roadFactor})
                      </p>
                      <p>Speed used: {liveEta.speedKmh} km/h</p>
                    </div>
                  ) : null}
                  {liveLocation ? (
                    <div className="text-xs text-slate-500">
                      Rider GPS: <span className="font-mono">{liveLocation.lat.toFixed(5)}, {liveLocation.lng.toFixed(5)}</span>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">No live rider GPS received yet.</div>
                  )}
                </CardBody>
              </Card>

              <Card>
                <CardHeader
                  title={`Event Stream (${tracking.timeline.length})`}
                  subtitle="Live SSE frames received on this connection."
                />
                <CardBody className="max-h-[260px] overflow-y-auto p-0">
                  {tracking.timeline.length === 0 ? (
                    <p className="p-5 text-xs text-slate-500">
                      {tracking.connectionState === 'error' || orderError
                        ? 'Stream stopped — no events received.'
                        : 'Waiting for SSE events…'}
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {tracking.timeline.map((item) => (
                        <li key={item.id} className="px-4 py-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-800">
                              <Radio className="h-3 w-3 text-tomato-500" />
                              {item.event}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {formatDateTime(item.receivedAt)}
                            </span>
                          </div>
                          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[10px] text-slate-500">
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
