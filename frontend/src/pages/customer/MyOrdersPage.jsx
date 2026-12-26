import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  MapPin,
  Package,
  PlusCircle,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { ORDER_STATUS } from '../../constants';
import { normalizeOrdersPage } from '../../utils/orderHistory';
import { canCustomerPayOrder } from '../../utils/paymentFlow';
import { formatCurrency, formatDateTime, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { SkeletonCard } from '../../components/common/Skeleton';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';

const PAGE_SIZE = 10;

const STATUS_TABS = [
  { key: 'ALL', label: 'All' },
  { key: ORDER_STATUS.PLACED, label: 'Placed' },
  { key: ORDER_STATUS.ACCEPTED, label: 'Accepted' },
  { key: ORDER_STATUS.READY, label: 'Ready' },
  { key: ORDER_STATUS.PICKED_UP, label: 'Picked Up' },
  { key: ORDER_STATUS.DELIVERED, label: 'Delivered' },
  { key: ORDER_STATUS.CANCELLED, label: 'Cancelled' },
];

export function MyOrdersPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { addOrder } = useSessionOrders();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [lookingUp, setLookingUp] = useState(false);

  const ordersQuery = useQuery({
    queryKey: ['orders-history', page, statusFilter],
    queryFn: ({ signal }) =>
      orderService.listOrders({ page, limit: PAGE_SIZE, status: statusFilter, signal }),
    placeholderData: (prev) => prev,
  });

  const { orders, pagination } = normalizeOrdersPage(ordersQuery.data, {
    fallbackPage: page,
    fallbackLimit: PAGE_SIZE,
  });

  const handleLookup = async (orderId) => {
    setLookingUp(true);
    try {
      const order = await orderService.getOrderById(orderId);
      queryClient.setQueryData(['order', order.id], order);
      addOrder(order.id);
      toast.success(`Loaded order ${shortId(order.id)}`);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Order not found or access denied'));
    } finally {
      setLookingUp(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
            Order history
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            My Orders
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Your complete order history retrieved live from{' '}
            <code className="rounded bg-cream-200/70 px-1.5 py-0.5 font-mono text-xs text-ink-700">
              GET /api/orders
            </code>
            .
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => ordersQuery.refetch()}
            loading={ordersQuery.isFetching}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Link to="/customer/restaurants">
            <Button size="sm">
              <PlusCircle className="h-4 w-4" /> Order Again
            </Button>
          </Link>
        </div>
      </div>

      <OrderLookupCard onLookup={handleLookup} loading={lookingUp} />

      <Card>
        <CardHeader
          title={`Orders (${pagination.total})`}
          subtitle="Sorted newest first. Open any order for full details, live tracking, or AI support."
          action={
            <div className="flex flex-wrap gap-1.5">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.key);
                    setPage(1);
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    statusFilter === tab.key
                      ? 'bg-gradient-to-r from-tomato-600 to-tomato-500 text-white shadow-sm'
                      : 'bg-cream-100 text-ink-600 hover:bg-cream-200 hover:text-ink-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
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
            <div
              role="alert"
              className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/80 p-6 text-center"
            >
              <p className="text-sm font-semibold text-rose-700">
                {getErrorMessage(ordersQuery.error, 'Failed to load order history')}
              </p>
              <Button variant="secondary" size="sm" onClick={() => ordersQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : orders.length === 0 ? (
            <EmptyState
              icon={Package}
              title={statusFilter === 'ALL' ? 'No orders yet' : `No ${statusFilter} orders found`}
              description={
                statusFilter === 'ALL'
                  ? 'Place your first order from a restaurant to see it appear here.'
                  : 'Try switching status filters or refresh your order history.'
              }
              action={
                statusFilter === 'ALL' ? (
                  <Link to="/customer/restaurants">
                    <Button size="sm">Browse Restaurants</Button>
                  </Link>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setStatusFilter('ALL');
                      setPage(1);
                    }}
                  >
                    Show All Orders
                  </Button>
                )
              }
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-cream-200 bg-cream-50/80 text-xs font-semibold uppercase tracking-wide text-ink-500">
                    <tr>
                      <th className="px-4 py-3">Order ID</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3">Placed</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-100">
                    {orders.map((order) => (
                      <tr key={order.id} className="transition hover:bg-cream-50/70">
                        <td className="px-4 py-3.5">
                          <Link
                            to={`/orders/${order.id}`}
                            className="font-mono text-xs font-semibold text-tomato-600 hover:text-tomato-700 hover:underline"
                          >
                            {shortId(order.id)}
                          </Link>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={order.status} />
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={order.paymentStatus} />
                        </td>
                        <td className="px-4 py-3.5 text-right font-display font-bold text-ink-900">
                          {formatCurrency(order.total)}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-ink-500">
                          {formatDateTime(order.createdAt)}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            {canCustomerPayOrder(order, user) ? (
                              <Link to={`/orders/${order.id}/pay`}>
                                <Button size="sm">
                                  <CreditCard className="h-3.5 w-3.5" />{' '}
                                  {order.paymentStatus === 'FAILED' ? 'Retry' : 'Pay'}
                                </Button>
                              </Link>
                            ) : null}
                            <Link to={`/tracking/${order.id}`} title="Live Track">
                              <Button variant="ghost" size="sm">
                                <MapPin className="h-3.5 w-3.5" /> Track
                              </Button>
                            </Link>
                            <Link to={`/support?orderId=${order.id}`} title="AI Support">
                              <Button variant="ghost" size="sm">
                                <Bot className="h-3.5 w-3.5" />
                              </Button>
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile card list */}
              <div className="space-y-3 md:hidden">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-cream-200 bg-cream-50/50 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/orders/${order.id}`}
                          className="font-mono text-xs font-bold text-tomato-600"
                        >
                          {shortId(order.id)}
                        </Link>
                        <p className="mt-0.5 text-[11px] text-ink-500">
                          {formatDateTime(order.createdAt)}
                        </p>
                      </div>
                      <span className="font-display text-base font-bold text-ink-900">
                        {formatCurrency(order.total)}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={order.status} />
                      <StatusBadge status={order.paymentStatus} />
                    </div>
                    <div className="mt-3 flex items-center gap-2 border-t border-cream-200/80 pt-3">
                      {canCustomerPayOrder(order, user) ? (
                        <Link to={`/orders/${order.id}/pay`} className="flex-1">
                          <Button size="sm" className="w-full">
                            <CreditCard className="h-3.5 w-3.5" />{' '}
                            {order.paymentStatus === 'FAILED' ? 'Retry Pay' : 'Pay'}
                          </Button>
                        </Link>
                      ) : null}
                      <Link to={`/orders/${order.id}`} className="flex-1">
                        <Button variant="secondary" size="sm" className="w-full">
                          Details <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                      <Link to={`/tracking/${order.id}`}>
                        <Button variant="ghost" size="sm" aria-label="Live Track">
                          <MapPin className="h-4 w-4" />
                        </Button>
                      </Link>
                      <Link to={`/support?orderId=${order.id}`}>
                        <Button variant="ghost" size="sm" aria-label="AI Support">
                          <Bot className="h-4 w-4" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                ))}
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
    </div>
  );
}
