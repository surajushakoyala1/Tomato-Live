import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bot, MapPin, Package, PlusCircle, Trash2 } from 'lucide-react';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { formatCurrency, formatDateTime, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { BackendGapNotice } from '../../components/common/BackendGapNotice';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';

export function MyOrdersPage() {
  const { orderIds, addOrder, removeOrder } = useSessionOrders();
  const [lookingUp, setLookingUp] = useState(false);

  const orderQueries = useQueries({
    queries: orderIds.map((id) => ({
      queryKey: ['order', id],
      queryFn: ({ signal }) => orderService.getOrderById(id, { signal }),
      retry: 1,
    })),
  });

  const handleLookup = async (orderId) => {
    setLookingUp(true);
    try {
      const order = await orderService.getOrderById(orderId);
      addOrder(order.id);
      toast.success(`Loaded order ${shortId(order.id)}`);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Order not found or access denied'));
    } finally {
      setLookingUp(false);
    }
  };

  const orderEntries = orderQueries.map((q, index) => ({ id: orderIds[index], query: q }));
  const loadedOrders = orderEntries.filter((entry) => entry.query.data);
  const failedOrders = orderEntries.filter((entry) => entry.query.isError);
  const isAnyLoading = orderEntries.some((entry) => entry.query.isLoading);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Orders</h1>
          <p className="text-sm text-slate-500">
            Live orders retrieved from <code className="font-mono text-xs">GET /api/orders/:id</code>.
          </p>
        </div>
        <Link to="/customer/orders/new">
          <Button>
            <PlusCircle className="h-4 w-4" /> Create Order
          </Button>
        </Link>
      </div>

      <BackendGapNotice
        title="No backend order-history list endpoint yet"
        endpoint="GET /api/orders"
        description="Orders you create or look up in this browser session are remembered in sessionStorage and fetched live from GET /api/orders/:id."
      />

      <OrderLookupCard onLookup={handleLookup} loading={lookingUp} />

      <Card>
        <CardHeader
          title={`Tracked Session Orders (${loadedOrders.length})`}
          subtitle="Click any order to view details, legal transitions, SSE tracking, or AI support."
        />
        <CardBody>
          {orderIds.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No orders loaded yet"
              description="Create a new order or look up an existing Order ID above."
              action={
                <Link to="/customer/orders/new">
                  <Button size="sm">Create Order</Button>
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50 text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Order ID</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Payment</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Updated</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadedOrders.map(({ id, query }) => {
                    const order = query.data;
                    return (
                      <tr key={id} className="hover:bg-slate-50/70">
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
                          {formatDateTime(order.updatedAt)}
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
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => removeOrder(order.id)}
                              title="Remove from session list"
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {isAnyLoading && loadedOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                        Loading session orders…
                      </td>
                    </tr>
                  ) : null}
                  {failedOrders.map(({ id, query }) => (
                    <tr key={`err-${id}`} className="bg-rose-50/40">
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{shortId(id)}</td>
                      <td colSpan={4} className="px-4 py-3 text-xs text-rose-700">
                        {getErrorMessage(query.error, 'Order could not be loaded')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeOrder(id)}
                          title="Remove from session list"
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
