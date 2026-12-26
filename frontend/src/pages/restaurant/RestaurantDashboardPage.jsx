import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertCircle,
  ChefHat,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Package,
  RefreshCw,
  Store,
  Timer,
} from 'lucide-react';
import { restaurantService } from '../../services/restaurantService';
import { orderService } from '../../services/orderService';
import { ORDER_STATUS } from '../../constants';
import {
  formatItemsList,
  getRestaurantOrderActions,
  getStatusCount,
} from '../../utils/restaurantOrders';
import { formatCurrency, formatDateTime, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { SkeletonCard } from '../../components/common/Skeleton';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';

const PAGE_SIZE = 10;

const FILTER_TABS = [
  { key: 'ALL', label: 'All' },
  { key: ORDER_STATUS.PLACED, label: 'Incoming' },
  { key: ORDER_STATUS.ACCEPTED, label: 'Preparing' },
  { key: ORDER_STATUS.READY, label: 'Ready' },
  { key: ORDER_STATUS.PICKED_UP, label: 'Picked Up' },
  { key: ORDER_STATUS.DELIVERED, label: 'Delivered' },
  { key: ORDER_STATUS.CANCELLED, label: 'Cancelled' },
];

export function RestaurantDashboardPage() {
  const queryClient = useQueryClient();
  const [selectedRestaurantId, setSelectedRestaurantId] = useState('');
  const [activeStatus, setActiveStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');

  const myRestaurantsQuery = useQuery({
    queryKey: ['my-restaurants'],
    queryFn: ({ signal }) => restaurantService.getMyRestaurants({ signal }),
  });

  const restaurants = useMemo(
    () => myRestaurantsQuery.data?.restaurants || [],
    [myRestaurantsQuery.data]
  );

  useEffect(() => {
    if (!selectedRestaurantId && restaurants.length > 0) {
      setSelectedRestaurantId(restaurants[0].id);
    } else if (
      selectedRestaurantId &&
      restaurants.length > 0 &&
      !restaurants.some((r) => r.id === selectedRestaurantId)
    ) {
      setSelectedRestaurantId(restaurants[0].id);
    }
  }, [restaurants, selectedRestaurantId]);

  const ordersQuery = useQuery({
    queryKey: ['restaurant-orders', selectedRestaurantId, activeStatus, page],
    queryFn: ({ signal }) =>
      restaurantService.getRestaurantOrders(selectedRestaurantId, {
        page,
        limit: PAGE_SIZE,
        status: activeStatus,
        signal,
      }),
    enabled: Boolean(selectedRestaurantId),
    refetchInterval: 15_000,
  });

  const transitionMutation = useMutation({
    mutationFn: ({ orderId, status, reason }) =>
      orderService.updateOrderStatus(orderId, { status, reason }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['restaurant-orders', selectedRestaurantId] });
      queryClient.setQueryData(['order', updated.id], updated);
      setCancelTarget(null);
      setCancelReason('');
      toast.success(
        updated.status === ORDER_STATUS.READY
          ? `Order ${shortId(updated.id)} marked READY — rider dispatch enqueued`
          : `Order ${shortId(updated.id)} updated to ${updated.status}`
      );
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, 'Status update rejected by backend'));
      // Re-sync feed in case another actor updated the order concurrently.
      queryClient.invalidateQueries({ queryKey: ['restaurant-orders', selectedRestaurantId] });
      setCancelTarget(null);
    },
  });

  const counts = ordersQuery.data?.counts || {};
  const orders = ordersQuery.data?.orders || [];
  const pagination = ordersQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const handleStatusChange = (nextStatus) => {
    setActiveStatus(nextStatus);
    setPage(1);
  };

  if (myRestaurantsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (myRestaurantsQuery.isError) {
    return (
      <Card>
        <CardBody className="space-y-3 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
            <AlertCircle className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-rose-700">
            {getErrorMessage(myRestaurantsQuery.error, 'Failed to load your restaurants')}
          </p>
          <Button variant="secondary" size="sm" onClick={() => myRestaurantsQuery.refetch()}>
            Retry
          </Button>
        </CardBody>
      </Card>
    );
  }

  if (restaurants.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
            Kitchen Console
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Restaurant Kitchen Dashboard
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Accept paid orders and mark them READY to trigger async BullMQ rider dispatch.
          </p>
        </div>
        <Card>
          <CardBody>
            <EmptyState
              icon={Store}
              title="No restaurant linked to this account"
              description="Your account does not own any restaurant document yet. In development, associate sample restaurants using: npm run seed:restaurants -- --owner-email=<your-restaurant-email>"
            />
          </CardBody>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
            Kitchen Console
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Restaurant Kitchen Dashboard
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Live incoming orders feed — accept paid orders and mark them READY for rider dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {restaurants.length > 1 ? (
            <select
              aria-label="Select restaurant"
              value={selectedRestaurantId}
              onChange={(e) => {
                setSelectedRestaurantId(e.target.value);
                setActiveStatus('ALL');
                setPage(1);
              }}
              className="rounded-xl border border-cream-200 bg-white px-3.5 py-2 text-sm font-semibold text-ink-800 shadow-card focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
            >
              {restaurants.map((rest) => (
                <option key={rest.id} value={rest.id}>
                  {rest.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-cream-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink-800 shadow-card">
              <Store className="h-3.5 w-3.5 text-tomato-600" />
              {restaurants[0]?.name}
            </span>
          )}

          <Button
            variant="secondary"
            size="sm"
            onClick={() => ordersQuery.refetch()}
            loading={ordersQuery.isFetching}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {/* Live status KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-ink-500">Incoming (PLACED)</p>
              <p className="mt-1.5 font-display text-3xl font-extrabold text-sky-700">
                {getStatusCount(counts, ORDER_STATUS.PLACED)}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
              <Package className="h-5 w-5" />
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-ink-500">Preparing (ACCEPTED)</p>
              <p className="mt-1.5 font-display text-3xl font-extrabold text-indigo-700">
                {getStatusCount(counts, ORDER_STATUS.ACCEPTED)}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <ChefHat className="h-5 w-5" />
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-ink-500">Ready for Pickup</p>
              <p className="mt-1.5 font-display text-3xl font-extrabold text-saffron-700">
                {getStatusCount(counts, ORDER_STATUS.READY)}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-saffron-50 text-saffron-600">
              <Timer className="h-5 w-5" />
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-ink-500">Delivered</p>
              <p className="mt-1.5 font-display text-3xl font-extrabold text-emerald-700">
                {getStatusCount(counts, ORDER_STATUS.DELIVERED)}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Live Orders Feed */}
      <Card>
        <CardHeader
          title={`Incoming Orders (${pagination.total})`}
          subtitle="Auto-refreshes every 15 seconds • newest orders first."
          action={
            <div className="flex flex-wrap gap-1.5">
              {FILTER_TABS.map((tab) => {
                const count = getStatusCount(counts, tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => handleStatusChange(tab.key)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      activeStatus === tab.key
                        ? 'bg-gradient-to-r from-tomato-600 to-tomato-500 text-white shadow-sm'
                        : 'bg-cream-100 text-ink-600 hover:bg-cream-200 hover:text-ink-900'
                    }`}
                  >
                    {tab.label} ({count})
                  </button>
                );
              })}
            </div>
          }
        />

        <CardBody>
          {ordersQuery.isLoading ? (
            <div className="space-y-3">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : ordersQuery.isError ? (
            <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/80 p-6 text-center">
              <p className="text-sm font-semibold text-rose-700">
                {getErrorMessage(ordersQuery.error, 'Failed to load incoming orders')}
              </p>
              <Button variant="secondary" size="sm" onClick={() => ordersQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : orders.length === 0 ? (
            <EmptyState
              icon={ChefHat}
              title={activeStatus === 'ALL' ? 'No orders yet' : `No ${activeStatus} orders`}
              description="New orders placed by customers for this restaurant will appear here automatically."
            />
          ) : (
            <>
              <div className="space-y-3">
                {orders.map((order) => {
                  const actions = getRestaurantOrderActions(order);
                  const isBusy =
                    transitionMutation.isPending &&
                    transitionMutation.variables?.orderId === order.id;

                  return (
                    <div
                      key={order.id}
                      className="flex flex-col gap-3 rounded-2xl border border-cream-200 bg-cream-50/40 p-4 transition hover:border-tomato-200 hover:bg-white hover:shadow-card sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/orders/${order.id}`}
                            className="font-mono text-sm font-bold text-tomato-600 hover:text-tomato-700 hover:underline"
                          >
                            {shortId(order.id)}
                          </Link>
                          <StatusBadge status={order.status} />
                          <StatusBadge status={order.paymentStatus} />
                          {order.customer?.name ? (
                            <span className="text-xs text-ink-500">
                              Customer:{' '}
                              <strong className="text-ink-800">{order.customer.name}</strong>
                            </span>
                          ) : null}
                        </div>

                        <p className="text-sm font-semibold text-ink-900">
                          {formatItemsList(order.items)}
                        </p>

                        <p className="text-xs text-ink-500">
                          Total:{' '}
                          <strong className="font-display text-ink-900">
                            {formatCurrency(order.total)}
                          </strong>{' '}
                          • Placed: {formatDateTime(order.createdAt)} • Updated:{' '}
                          {formatDateTime(order.updatedAt)}
                        </p>

                        {actions.some((a) => a.hint) ? (
                          <p className="text-[11px] font-semibold text-saffron-700">
                            {actions.find((a) => a.hint)?.hint}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {actions.map((action) => (
                          <Button
                            key={action.status}
                            size="sm"
                            variant={action.variant}
                            disabled={action.disabled || transitionMutation.isPending}
                            loading={
                              isBusy && transitionMutation.variables?.status === action.status
                            }
                            onClick={() =>
                              action.requiresConfirm
                                ? setCancelTarget(order)
                                : transitionMutation.mutate({
                                    orderId: order.id,
                                    status: action.status,
                                  })
                            }
                          >
                            {action.label}
                          </Button>
                        ))}
                        <Link to={`/orders/${order.id}`}>
                          <Button size="sm" variant="secondary">
                            Details
                          </Button>
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>

              {pagination.totalPages > 1 ? (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-cream-200 pt-4 text-xs text-ink-600">
                  <span>
                    Page <strong className="text-ink-900">{pagination.page}</strong> of{' '}
                    <strong className="text-ink-900">{pagination.totalPages}</strong> (
                    {pagination.total} orders)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={pagination.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" /> Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={pagination.page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardBody>
      </Card>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel this order?"
        message={
          cancelTarget
            ? `Order ${shortId(cancelTarget.id)} will transition to CANCELLED per backend cancellation rules.`
            : ''
        }
        confirmLabel="Confirm Cancellation"
        loading={transitionMutation.isPending}
        onCancel={() => {
          setCancelTarget(null);
          setCancelReason('');
        }}
        onConfirm={() =>
          transitionMutation.mutate({
            orderId: cancelTarget.id,
            status: ORDER_STATUS.CANCELLED,
            reason: cancelReason.trim() || 'Cancelled by restaurant',
          })
        }
      >
        <label htmlFor="rest-cancel-reason" className="block text-xs font-semibold text-ink-700">
          Cancellation reason (optional)
        </label>
        <textarea
          id="rest-cancel-reason"
          rows={2}
          maxLength={300}
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder="e.g. Item out of stock"
          className="mt-1.5 w-full rounded-xl border border-cream-200 bg-cream-50/50 px-3 py-2 text-sm text-ink-900 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
        />
      </ConfirmDialog>
    </div>
  );
}
