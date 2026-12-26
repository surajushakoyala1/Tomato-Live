import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MapPin, Package } from 'lucide-react';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { ORDER_STATUS } from '../../constants';
import { formatCurrency, formatDateTime, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button } from '../../components/common/Button';
import { BackendGapNotice } from '../../components/common/BackendGapNotice';
import { EmptyState } from '../../components/common/EmptyState';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';

const PAGE_SIZE = 10;

export function AdminOrdersPage() {
  const { orderIds, addOrder } = useSessionOrders();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [lookingUp, setLookingUp] = useState(false);

  const queries = useQueries({
    queries: orderIds.map((id) => ({
      queryKey: ['order', id],
      queryFn: ({ signal }) => orderService.getOrderById(id, { signal }),
      retry: 1,
    })),
  });

  const orders = queries.map((q) => q.data).filter(Boolean);

  const filtered = useMemo(() => {
    return orders.filter((order) => {
      if (statusFilter !== 'ALL' && order.status !== statusFilter) return false;
      if (search.trim()) {
        const needle = search.trim().toLowerCase();
        return (
          order.id.toLowerCase().includes(needle) ||
          (order.restaurantId || '').toLowerCase().includes(needle) ||
          (order.riderId || '').toLowerCase().includes(needle)
        );
      }
      return true;
    });
  }, [orders, statusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const handleLookup = async (id) => {
    setLookingUp(true);
    try {
      const order = await orderService.getOrderById(id);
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
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Order Management</h1>
        <p className="text-sm text-slate-500">Filter, inspect, and manage loaded orders.</p>
      </div>

      <BackendGapNotice
        title="Full database order listing endpoint unavailable"
        endpoint="GET /api/orders"
        description="Use Order Lookup below to inspect any real MongoDB Order ID via GET /api/orders/:id."
      />

      <OrderLookupCard onLookup={handleLookup} loading={lookingUp} />

      <Card>
        <CardHeader
          title={`Orders (${filtered.length})`}
          action={
            <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter by ID…"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-tomato-500 focus:outline-none"
                />
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-tomato-500 focus:outline-none"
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
          {filtered.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No matching orders"
              description="Look up an Order ID above or adjust your active filters."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50 text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Order ID</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Payment</th>
                    <th className="px-4 py-3">Rider</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Updated</th>
                    <th className="px-4 py-3 text-right">Track</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginated.map((order) => (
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
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {order.riderId ? shortId(order.riderId) : 'Unassigned'}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {formatCurrency(order.total)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {formatDateTime(order.updatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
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
              {totalPages > 1 ? (
                <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
                  <span>
                    Page {currentPage} of {totalPages} ({filtered.length} total)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={currentPage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={currentPage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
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
