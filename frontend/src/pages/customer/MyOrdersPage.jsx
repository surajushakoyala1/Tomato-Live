import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bot, MapPin, Package, PlusCircle, RefreshCw } from 'lucide-react';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { ORDER_STATUS } from '../../constants';
import { normalizeOrdersPage } from '../../utils/orderHistory';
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Orders</h1>
          <p className="text-sm text-slate-500">
            Your complete order history retrieved live from{' '}
            <code className="font-mono text-xs">GET /api/orders</code>.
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
          <Link to="/customer/orders/new">
            <Button>
              <PlusCircle className="h-4 w-4" /> Create Order
            </Button>
          </Link>
        </div>
      </div>

      <OrderLookupCard onLookup={handleLookup} loading={lookingUp} />

      <Card>
        <CardHeader
          title={`Order History (${pagination.total})`}
          subtitle="Sorted newest first. Click any order for details, SSE tracking, or AI support."
          action={
            <div className="flex flex-wrap gap-1">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.key);
                    setPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    statusFilter === tab.key
                      ? 'bg-tomato-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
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
              className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-6 text-center"
            >
              <p className="text-sm font-medium text-rose-700">
                {getErrorMessage(ordersQuery.error, 'Failed to load order history')}
              </p>
              <Button variant="secondary" size="sm" onClick={() => ordersQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : orders.length === 0 ? (
            <EmptyState
              icon={Package}
              title={
                statusFilter === 'ALL' ? 'No orders yet' : `No ${statusFilter} orders found`
              }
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
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Order ID</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3">Placed</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orders.map((order) => (
                      <tr key={order.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <Link
                            to={`/orders/${order.id}`}
                            className="font-mono text-xs font-semibold text-tomato-700 hover:underline"
                          >
                            {shortId(order.id)}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={order.status} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={order.paymentStatus} />
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900">
                          {formatCurrency(order.total)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {formatDateTime(order.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Link to={`/tracking/${order.id}`} title="Live Track">
                              <Button variant="ghost" size="sm">
                                <MapPin className="h-3.5 w-3.5" />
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
    </div>
  );
}
