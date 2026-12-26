import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Activity, Check, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { riderService } from '../../services/riderService';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { ORDER_STATUS } from '../../constants';
import { formatCurrency, getErrorCode, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { BackendGapNotice } from '../../components/common/BackendGapNotice';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';
import { RiderLocationPanel } from './RiderLocationPanel';

export function RiderDashboardPage({ section = 'all' }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { orderIds, addOrder } = useSessionOrders();
  const [lookingUp, setLookingUp] = useState(false);

  const {
    data: offersData,
    isLoading: offersLoading,
    refetch: refetchOffers,
    isFetching: offersFetching,
  } = useQuery({
    queryKey: ['rider-offers', user?.id],
    queryFn: ({ signal }) => riderService.getOffers(user.id, { signal }),
    enabled: Boolean(user?.id) && (section === 'all' || section === 'offers'),
    refetchInterval: 5000,
  });

  const acceptMutation = useMutation({
    mutationFn: (offerId) => riderService.acceptOffer(user.id, offerId),
    onSuccess: (res) => {
      toast.success(`Offer accepted! Assigned to order ${shortId(res.order_id)}`);
      addOrder(res.order_id);
      queryClient.invalidateQueries({ queryKey: ['rider-offers', user.id] });
      queryClient.invalidateQueries({ queryKey: ['order', res.order_id] });
    },
    onError: (err) => {
      const code = getErrorCode(err);
      if (code === 'OFFER_EXPIRED') {
        toast.error('Offer expired before acceptance (HTTP 409).');
      } else if (code === 'RIDER_AT_CAPACITY') {
        toast.error('You are currently at maximum delivery capacity.');
      } else {
        toast.error(getErrorMessage(err));
      }
      queryClient.invalidateQueries({ queryKey: ['rider-offers', user.id] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (offerId) => riderService.rejectOffer(user.id, offerId),
    onSuccess: () => {
      toast.info('Offer rejected. Next eligible rider will be offered.');
      queryClient.invalidateQueries({ queryKey: ['rider-offers', user.id] });
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
      queryClient.invalidateQueries({ queryKey: ['rider-offers', user.id] });
    },
  });

  const orderQueries = useQueries({
    queries: orderIds.map((id) => ({
      queryKey: ['order', id],
      queryFn: ({ signal }) => orderService.getOrderById(id, { signal }),
      retry: 1,
    })),
  });

  const statusMutation = useMutation({
    mutationFn: ({ orderId, status }) => orderService.updateOrderStatus(orderId, { status }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['order', updated.id], updated);
      toast.success(`Order ${shortId(updated.id)} marked ${updated.status}`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleLookup = async (id) => {
    setLookingUp(true);
    try {
      const order = await orderService.getOrderById(id);
      addOrder(order.id);
      toast.success(`Loaded assigned order ${shortId(order.id)}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLookingUp(false);
    }
  };

  const offers = offersData?.offers || [];
  const assignedOrders = orderQueries
    .map((q) => q.data)
    .filter((o) => o && String(o.riderId) === String(user?.id));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {section === 'offers'
            ? 'Incoming Delivery Offers'
            : section === 'location'
              ? 'Rider Location Sharing'
              : 'Delivery Rider Dashboard'}
        </h1>
        <p className="text-sm text-slate-500">
          Accept/reject real BullMQ dispatch offers and share live GPS coordinates with Redis GEO.
        </p>
      </div>

      {section === 'all' || section === 'location' ? <RiderLocationPanel /> : null}

      {section === 'all' || section === 'offers' ? (
        <>
          <BackendGapNotice
            title="Offer expiry countdown note"
            endpoint="GET /api/riders/:id/offers"
            description="Per the assessment contract, the offers endpoint returns strictly { offers: [{ offer_id, order_id }] } without an expiresAt field. Backend strictly enforces the 30-second TTL and returns HTTP 409 OFFER_EXPIRED on late acceptance."
          />

          <Card>
            <CardHeader
              title={`Pending Delivery Offers (${offers.length})`}
              subtitle="Auto-polls GET /api/riders/:id/offers every 5 seconds."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => refetchOffers()}
                  loading={offersFetching}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </Button>
              }
            />
            <CardBody>
              {offersLoading ? (
                <p className="text-sm text-slate-500">Checking for offers…</p>
              ) : offers.length === 0 ? (
                <EmptyState
                  icon={Activity}
                  title="No pending offers"
                  description="Enable GPS location sharing so the dispatch worker sees you online within range."
                />
              ) : (
                <div className="space-y-3">
                  {offers.map((offer) => (
                    <div
                      key={offer.offer_id}
                      className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-slate-900">
                          New Offer:{' '}
                          <code className="font-mono text-xs">{offer.offer_id}</code>
                        </p>
                        <p className="text-xs text-slate-600">
                          Order ID: <code className="font-mono">{offer.order_id}</code> • 30s server
                          TTL
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="success"
                          loading={
                            acceptMutation.isPending &&
                            acceptMutation.variables === offer.offer_id
                          }
                          onClick={() => acceptMutation.mutate(offer.offer_id)}
                        >
                          <Check className="h-3.5 w-3.5" /> Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          loading={
                            rejectMutation.isPending &&
                            rejectMutation.variables === offer.offer_id
                          }
                          onClick={() => rejectMutation.mutate(offer.offer_id)}
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </>
      ) : null}

      {section === 'all' ? (
        <>
          <OrderLookupCard
            title="Load Assigned Order"
            subtitle="Inspect an order already assigned to you."
            onLookup={handleLookup}
            loading={lookingUp}
          />

          <Card>
            <CardHeader title={`Assigned Deliveries (${assignedOrders.length})`} />
            <CardBody>
              {assignedOrders.length === 0 ? (
                <EmptyState
                  icon={Activity}
                  title="No assigned deliveries loaded"
                  description="Accepted offers appear here immediately with Picked Up / Delivered actions."
                />
              ) : (
                <div className="space-y-3">
                  {assignedOrders.map((order) => (
                    <div
                      key={order.id}
                      className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/orders/${order.id}`}
                            className="font-mono text-sm font-semibold text-tomato-700 hover:underline"
                          >
                            {shortId(order.id)}
                          </Link>
                          <StatusBadge status={order.status} />
                        </div>
                        <p className="text-xs text-slate-500">
                          Total: {formatCurrency(order.total)} • Dest:{' '}
                          {order.deliveryLocation?.lat?.toFixed(4)},{' '}
                          {order.deliveryLocation?.lng?.toFixed(4)}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {order.status === ORDER_STATUS.READY ? (
                          <Button
                            size="sm"
                            loading={
                              statusMutation.isPending &&
                              statusMutation.variables?.orderId === order.id
                            }
                            onClick={() =>
                              statusMutation.mutate({
                                orderId: order.id,
                                status: ORDER_STATUS.PICKED_UP,
                              })
                            }
                          >
                            Mark Picked Up
                          </Button>
                        ) : null}
                        {order.status === ORDER_STATUS.PICKED_UP ? (
                          <Button
                            size="sm"
                            variant="success"
                            loading={
                              statusMutation.isPending &&
                              statusMutation.variables?.orderId === order.id
                            }
                            onClick={() =>
                              statusMutation.mutate({
                                orderId: order.id,
                                status: ORDER_STATUS.DELIVERED,
                              })
                            }
                          >
                            Mark Delivered
                          </Button>
                        ) : null}
                        <Link to={`/orders/${order.id}`}>
                          <Button size="sm" variant="secondary">
                            Details
                          </Button>
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </>
      ) : null}
    </div>
  );
}
