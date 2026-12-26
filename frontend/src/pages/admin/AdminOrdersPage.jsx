import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, MapPin, Package, RefreshCw } from 'lucide-react';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { ORDER_STATUS } from '../../constants';
import { normalizeOrdersPage } from '../../utils/orderHistory';
import { formatCurrency, formatDateTime, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button } from '../../components/common/Button';
import { EmptyState } from '../../components/common/EmptyState';
import { SkeletonCard } from '../../components/common/Skeleton';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';

const PAGE_SIZE = 10;

export function AdminOrdersPage() {
  const queryClient = useQueryClient();
  const { addOrder } = useSessionOrders();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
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

  const filtered = useMemo(() => {
    if (!search.trim()) return orders;
    const needle = search.trim().toLowerCase();
    return orders.filter(
      (order) =>
        order.id.toLowerCase().includes(needle) ||
        (order.restaurantId || '').toLowerCase().includes(needle) ||
        (order.riderId || '').toLowerCase().includes(needle) ||
        (order.customerId || '').toLowerCase().includes(needle)
    );
  }, [orders, search]);

  const handleLookup = async (id) => {
    setLookingUp(true);
    try {
      const order = await orderService.getOrderById(id);
      queryClient.setQueryData(['order', order.id], order);
      addOrder(order.id);
      toast.success(`Loaded order ${shortId(order.id)}`);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setLookingUp(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
            Platform orders
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Order Management
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            All platform orders loaded live from{' '}
            <code className="rounded bg-cream-200/70 px-1.5 py-0.5 font-mono text-xs text-ink-700">
              GET /api/orders
            </code>{' '}
            (newest first).
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => ordersQuery.refetch()}
          loading={ordersQuery.isFetching}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      <OrderLookupCard onLookup={handleLookup} loading={lookingUp} />

      <Card>
        <CardHeader
          title={`Orders (${pagination.total})`}
          subtitle={
            search.trim() ? `Showing ${filtered.length} matching ID on current page.` : undefined
          }
          action={
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter current page by ID…"
                aria-label="Filter orders on current page by ID"
                className="rounded-xl border border-cream-200 bg-cream-50/50 px-3 py-1.5 text-xs text-ink-900 placeholder:text-ink-400 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
              />
              <select
                value={statusFilter}
                aria-label="Filter orders by status"
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-xl border border-cream-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-800 focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
              >
                <option value="ALL">All Statuses</option>
                {Object.values(ORDER_STATUS).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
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
                {getErrorMessage(ordersQuery.error, 'Failed to load orders')}
              </p>
              <Button variant="secondary" size="sm" onClick={() => ordersQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No matching orders"
              description={
                statusFilter === 'ALL' && !search.trim()
                  ? 'No orders exist yet.'
                  : 'Adjust your active status or ID filter to see matching orders.'
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-cream-200 bg-cream-50/80 text-xs font-semibold uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="px-4 py-3">Order ID</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Payment</th>
                    <th className="px-4 py-3">Rider</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Placed</th>
                    <th className="px-4 py-3 text-right">Track</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-100">
                  {filtered.map((order) => (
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
                      <td className="px-4 py-3.5 font-mono text-xs text-ink-600">
                        {order.riderId ? shortId(order.riderId) : 'Unassigned'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-display font-bold text-ink-900">
                        {formatCurrency(order.total)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-ink-500">
                        {formatDateTime(order.createdAt)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <Link to={`/tracking/${order.id}`}>
                          <Button variant="ghost" size="sm">
                            <MapPin className="h-3.5 w-3.5" />
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {pagination.totalPages > 1 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cream-200 px-4 py-3.5 text-xs text-ink-600">
                  <span>
                    Page <strong className="text-ink-900">{pagination.page}</strong> of{' '}
                    <strong className="text-ink-900">{pagination.totalPages}</strong> (
                    {pagination.total} total)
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
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
