import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Activity, Bike, Check, Info, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { riderService } from '../../services/riderService';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { ORDER_STATUS } from '../../constants';
import { normalizeOrdersPage } from '../../utils/orderHistory';
import {
  classifyOffersViewState,
  getOfferActionErrorMessage,
} from '../../utils/riderOffers';
import { formatCurrency, getErrorCode, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';
import { RiderLocationPanel } from './RiderLocationPanel';

export function RiderDashboardPage({ section = 'all' }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { addOrder } = useSessionOrders();
  const [lookingUp, setLookingUp] = useState(false);

  const {
    data: offersData,
    isLoading: offersLoading,
    isError: offersError,
    error: offersQueryError,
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
      queryClient.invalidateQueries({ queryKey: ['rider-assigned-orders', user.id] });
      queryClient.invalidateQueries({ queryKey: ['order', res.order_id] });
    },
    onError: (err) => {
      const code = getErrorCode(err);
      toast.error(getOfferActionErrorMessage(code, getErrorMessage(err)));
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

  const assignedOrdersQuery = useQuery({
    queryKey: ['rider-assigned-orders', user?.id],
    queryFn: ({ signal }) => orderService.listOrders({ page: 1, limit: 20, signal }),
    enabled: Boolean(user?.id) && section === 'all',
    refetchInterval: 10_000,
  });

  const statusMutation = useMutation({
    mutationFn: ({ orderId, status }) => orderService.updateOrderStatus(orderId, { status }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['order', updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ['rider-assigned-orders', user?.id] });
      toast.success(`Order ${shortId(updated.id)} marked ${updated.status}`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleLookup = async (id) => {
    setLookingUp(true);
    try {
      const order = await orderService.getOrderById(id);
      queryClient.setQueryData(['order', order.id], order);
      addOrder(order.id);
      queryClient.invalidateQueries({ queryKey: ['rider-assigned-orders', user?.id] });
      toast.success(`Loaded assigned order ${shortId(order.id)}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLookingUp(false);
    }
  };

  const offersView = classifyOffersViewState({
    isLoading: offersLoading,
    isError: offersError,
    data: offersData,
  });
  const offers = offersView.offers;
  const { orders: assignedOrders } = normalizeOrdersPage(assignedOrdersQuery.data, {
    fallbackPage: 1,
    fallbackLimit: 20,
  });

  return (
    <div className="space-y-6">
      <div>
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
          <Bike className="h-3.5 w-3.5" /> Rider Portal
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          {section === 'offers'
            ? 'Incoming Delivery Offers'
            : section === 'location'
              ? 'Rider Location Sharing'
              : 'Delivery Rider Dashboard'}
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Accept or reject real BullMQ dispatch offers and share live GPS coordinates with Redis
          GEO.
        </p>
      </div>

      {section === 'all' || section === 'location' ? <RiderLocationPanel /> : null}

      {section === 'all' || section === 'offers' ? (
        <>
          <div
            role="note"
            className="flex items-start gap-3 rounded-2xl border border-cream-200 bg-white p-4 text-xs text-ink-600 shadow-card"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-tomato-500" aria-hidden="true" />
            <p className="leading-relaxed">
              Live offers are fetched from{' '}
              <code className="rounded bg-cream-100 px-1.5 py-0.5 font-mono text-[11px] text-ink-800">
                GET /api/riders/:id/offers
              </code>
              . Per the assessment contract, responses contain only{' '}
              <code className="font-mono text-[11px]">offer_id</code> and{' '}
              <code className="font-mono text-[11px]">order_id</code> (no{' '}
              <code className="font-mono text-[11px]">expiresAt</code> countdown). The server
              enforces the 30-second acceptance window and returns{' '}
              <code className="font-mono text-[11px]">HTTP 409 OFFER_EXPIRED</code> on late
              acceptance.
            </p>
          </div>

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
              {offersView.kind === 'loading' ? (
                <p className="text-sm text-ink-500">Checking for offers…</p>
              ) : offersView.kind === 'error' ? (
                <div
                  role="alert"
                  className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/80 p-5 text-center text-xs text-rose-800"
                >
                  <p className="font-semibold">
                    {getErrorMessage(offersQueryError, 'Failed to fetch delivery offers')}
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => refetchOffers()}>
                    Retry
                  </Button>
                </div>
              ) : offersView.kind === 'empty' ? (
                <EmptyState
                  icon={Activity}
                  title="No pending offers"
                  description="Stay online with GPS sharing enabled. Offers appear automatically once a paid order is accepted by a restaurant and marked READY."
                />
              ) : (
                <div className="space-y-3">
                  {offers.map((offer) => (
                    <div
                      key={offer.offer_id}
                      className="flex flex-col gap-3 rounded-2xl border border-saffron-200 bg-saffron-50/60 p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <p className="font-display text-sm font-bold text-ink-900">
                          New Offer:{' '}
                          <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs text-ink-800">
                            {offer.offer_id}
                          </code>
                        </p>
                        <p className="text-xs text-ink-600">
                          Order ID: <code className="font-mono">{offer.order_id}</code> • 30s server
                          TTL
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="success"
                          loading={
                            acceptMutation.isPending && acceptMutation.variables === offer.offer_id
                          }
                          onClick={() => acceptMutation.mutate(offer.offer_id)}
                        >
                          <Check className="h-3.5 w-3.5" /> Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          loading={
                            rejectMutation.isPending && rejectMutation.variables === offer.offer_id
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
            <CardHeader
              title={`Assigned Deliveries (${assignedOrders.length})`}
              subtitle="Loaded live from GET /api/orders."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => assignedOrdersQuery.refetch()}
                  loading={assignedOrdersQuery.isFetching}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </Button>
              }
            />
            <CardBody>
              {assignedOrdersQuery.isLoading ? (
                <p className="text-sm text-ink-500">Loading assigned deliveries…</p>
              ) : assignedOrdersQuery.isError ? (
                <div
                  role="alert"
                  className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/80 p-5 text-center text-xs text-rose-800"
                >
                  <p className="font-semibold">
                    {getErrorMessage(
                      assignedOrdersQuery.error,
                      'Failed to load assigned deliveries'
                    )}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => assignedOrdersQuery.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              ) : assignedOrders.length === 0 ? (
                <EmptyState
                  icon={Activity}
                  title="No assigned deliveries"
                  description="Accepted offers appear here immediately with Picked Up / Delivered actions."
                />
              ) : (
                <div className="space-y-3">
                  {assignedOrders.map((order) => (
                    <div
                      key={order.id}
                      className="flex flex-col gap-3 rounded-2xl border border-cream-200 bg-cream-50/40 p-4 transition hover:border-tomato-200 hover:bg-white hover:shadow-card sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/orders/${order.id}`}
                            className="font-mono text-sm font-bold text-tomato-600 hover:text-tomato-700 hover:underline"
                          >
                            {shortId(order.id)}
                          </Link>
                          <StatusBadge status={order.status} />
                        </div>
                        <p className="text-xs text-ink-500">
                          Total:{' '}
                          <strong className="font-display text-ink-900">
                            {formatCurrency(order.total)}
                          </strong>{' '}
                          • Dest: {order.deliveryLocation?.lat?.toFixed(4)},{' '}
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
