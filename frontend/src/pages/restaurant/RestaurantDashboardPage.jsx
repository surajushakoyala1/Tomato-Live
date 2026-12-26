import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertCircle,
  ChefHat,
  CheckCircle2,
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
        <CardBody className="space-y-3 py-10 text-center">
          <AlertCircle className="mx-auto h-9 w-9 text-rose-500" />
          <p className="text-sm font-medium text-rose-700">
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
          <h1 className="text-2xl font-bold text-slate-900">Restaurant Kitchen Dashboard</h1>
          <p className="text-sm text-slate-500">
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
          <h1 className="text-2xl font-bold text-slate-900">Restaurant Kitchen Dashboard</h1>
          <p className="text-sm text-slate-500">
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
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-tomato-500 focus:outline-none"
            >
              {restaurants.map((rest) => (
                <option key={rest.id} value={rest.id}>
                  {rest.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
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
      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Incoming (PLACED)</p>
              <p className="mt-1 text-2xl font-bold text-sky-700">
                {getStatusCount(counts, ORDER_STATUS.PLACED)}
              </p>
            </div>
            <Package className="h-5 w-5 text-sky-500" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Preparing (ACCEPTED)</p>
              <p className="mt-1 text-2xl font-bold text-indigo-700">
                {getStatusCount(counts, ORDER_STATUS.ACCEPTED)}
              </p>
            </div>
            <ChefHat className="h-5 w-5 text-indigo-500" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Ready for Pickup</p>
              <p className="mt-1 text-2xl font-bold text-amber-700">
                {getStatusCount(counts, ORDER_STATUS.READY)}
              </p>
            </div>
            <Timer className="h-5 w-5 text-amber-500" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Delivered</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {getStatusCount(counts, ORDER_STATUS.DELIVERED)}
              </p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </CardBody>
        </Card>
      </div>

      {/* Live Orders Feed */}
      <Card>
        <CardHeader
          title={`Incoming Orders (${pagination.total})`}
          subtitle="Auto-refreshes every 15 seconds • newest orders first."
          action={
            <div className="flex flex-wrap gap-1">
              {FILTER_TABS.map((tab) => {
                const count = getStatusCount(counts, tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => handleStatusChange(tab.key)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      activeStatus === tab.key
                        ? 'bg-tomato-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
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
            <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
              <p className="text-sm font-medium text-rose-700">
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
                      className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-slate-300 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/orders/${order.id}`}
                            className="font-mono text-sm font-semibold text-tomato-700 hover:underline"
                          >
                            {shortId(order.id)}
                          </Link>
                          <StatusBadge status={order.status} />
                          <StatusBadge status={order.paymentStatus} />
                          {order.customer?.name ? (
                            <span className="text-xs text-slate-500">
                              Customer: <strong className="text-slate-700">{order.customer.name}</strong>
                            </span>
                          ) : null}
                        </div>

                        <p className="text-sm font-medium text-slate-800">
                          {formatItemsList(order.items)}
                        </p>

                        <p className="text-xs text-slate-500">
                          Total: <strong className="text-slate-900">{formatCurrency(order.total)}</strong>{' '}
                          • Placed: {formatDateTime(order.createdAt)} • Updated:{' '}
                          {formatDateTime(order.updatedAt)}
                        </p>

                        {actions.some((a) => a.hint) ? (
                          <p className="text-[11px] font-medium text-amber-700">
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
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-600">
                  <span>
                    Page <strong>{pagination.page}</strong> of{' '}
                    <strong>{pagination.totalPages}</strong> ({pagination.total} orders)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={pagination.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={pagination.page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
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
        <label htmlFor="rest-cancel-reason" className="block text-xs font-semibold text-slate-700">
          Cancellation reason (optional)
        </label>
        <textarea
          id="rest-cancel-reason"
          rows={2}
          maxLength={300}
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder="e.g. Item out of stock"
          className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
        />
      </ConfirmDialog>
    </div>
  );
}
