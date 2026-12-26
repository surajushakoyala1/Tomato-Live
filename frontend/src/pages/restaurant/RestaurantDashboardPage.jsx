import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChefHat, CheckCircle2, Package, Timer } from 'lucide-react';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { ORDER_STATUS, PAYMENT_STATUS } from '../../constants';
import { formatCurrency, formatDateTime, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BackendGapNotice } from '../../components/common/BackendGapNotice';
import { EmptyState } from '../../components/common/EmptyState';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';

const FILTER_TABS = [
  { key: 'ALL', label: 'All' },
  { key: ORDER_STATUS.PLACED, label: 'Incoming' },
  { key: ORDER_STATUS.ACCEPTED, label: 'Preparing' },
  { key: ORDER_STATUS.READY, label: 'Ready' },
  { key: ORDER_STATUS.DELIVERED, label: 'Completed' },
];

export function RestaurantDashboardPage() {
  const { orderIds, addOrder } = useSessionOrders();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('ALL');
  const [lookingUp, setLookingUp] = useState(false);

  const queries = useQueries({
    queries: orderIds.map((id) => ({
      queryKey: ['order', id],
      queryFn: ({ signal }) => orderService.getOrderById(id, { signal }),
      retry: 1,
    })),
  });

  const orders = queries.map((q) => q.data).filter(Boolean);

  const counts = useMemo(() => {
    const out = { PLACED: 0, ACCEPTED: 0, READY: 0, DELIVERED: 0 };
    for (const o of orders) {
      if (o.status in out) out[o.status] += 1;
    }
    return out;
  }, [orders]);

  const filtered = orders.filter((o) => activeTab === 'ALL' || o.status === activeTab);

  const transitionMutation = useMutation({
    mutationFn: ({ orderId, status }) => orderService.updateOrderStatus(orderId, { status }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['order', updated.id], updated);
      toast.success(
        updated.status === ORDER_STATUS.READY
          ? `Order ${shortId(updated.id)} marked READY — rider dispatch enqueued`
          : `Order ${shortId(updated.id)} updated to ${updated.status}`
      );
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, 'Status update rejected by backend'));
    },
  });

  const handleLookup = async (orderId) => {
    setLookingUp(true);
    try {
      const order = await orderService.getOrderById(orderId);
      addOrder(order.id);
      toast.success(`Loaded order ${shortId(order.id)}`);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Order not found or not owned by your restaurant'));
    } finally {
      setLookingUp(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Restaurant Kitchen Dashboard</h1>
        <p className="text-sm text-slate-500">
          Accept paid orders and mark them READY to trigger async BullMQ rider dispatch.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Incoming (PLACED)</p>
              <p className="mt-1 text-2xl font-bold text-sky-700">{counts.PLACED}</p>
            </div>
            <Package className="h-5 w-5 text-sky-500" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Preparing (ACCEPTED)</p>
              <p className="mt-1 text-2xl font-bold text-indigo-700">{counts.ACCEPTED}</p>
            </div>
            <ChefHat className="h-5 w-5 text-indigo-500" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Ready for Pickup</p>
              <p className="mt-1 text-2xl font-bold text-amber-700">{counts.READY}</p>
            </div>
            <Timer className="h-5 w-5 text-amber-500" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Delivered</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">{counts.DELIVERED}</p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </CardBody>
        </Card>
      </div>

      <BackendGapNotice
        title="No restaurant incoming-orders feed endpoint yet"
        endpoint="GET /api/restaurants/:id/orders"
        description="Load any order belonging to your restaurant by ID below. Only legal restaurant-side transitions (ACCEPTED after payment, READY, and CANCELLED from PLACED/ACCEPTED) are enabled."
      />

      <OrderLookupCard
        title="Load Restaurant Order"
        subtitle="Fetches from GET /api/orders/:id with restaurant ownership verification."
        onLookup={handleLookup}
        loading={lookingUp}
      />

      <Card>
        <CardHeader
          title={`Orders Queue (${filtered.length})`}
          action={
            <div className="flex flex-wrap gap-1">
              {FILTER_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    activeTab === tab.key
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
          {filtered.length === 0 ? (
            <EmptyState
              icon={ChefHat}
              title="No orders in this queue"
              description="Load an Order ID above to accept and prepare kitchen orders."
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((order) => {
                const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
                const isBusy =
                  transitionMutation.isPending && transitionMutation.variables?.orderId === order.id;

                return (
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
                        <StatusBadge status={order.paymentStatus} />
                      </div>
                      <p className="text-xs text-slate-500">
                        Total: <strong className="text-slate-800">{formatCurrency(order.total)}</strong>{' '}
                        • Items: {(order.items || []).reduce((s, i) => s + i.quantity, 0)} •{' '}
                        {formatDateTime(order.updatedAt)}
                      </p>
                      {order.status === ORDER_STATUS.PLACED && !isPaid ? (
                        <p className="text-[11px] font-medium text-amber-700">
                          Awaiting payment confirmation before restaurant acceptance.
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {order.status === ORDER_STATUS.PLACED ? (
                        <Button
                          size="sm"
                          disabled={!isPaid}
                          loading={isBusy && transitionMutation.variables?.status === ORDER_STATUS.ACCEPTED}
                          onClick={() =>
                            transitionMutation.mutate({
                              orderId: order.id,
                              status: ORDER_STATUS.ACCEPTED,
                            })
                          }
                        >
                          Accept Order
                        </Button>
                      ) : null}

                      {order.status === ORDER_STATUS.ACCEPTED ? (
                        <Button
                          size="sm"
                          loading={isBusy && transitionMutation.variables?.status === ORDER_STATUS.READY}
                          onClick={() =>
                            transitionMutation.mutate({
                              orderId: order.id,
                              status: ORDER_STATUS.READY,
                            })
                          }
                        >
                          Mark Ready
                        </Button>
                      ) : null}

                      {order.status === ORDER_STATUS.PLACED || order.status === ORDER_STATUS.ACCEPTED ? (
                        <Button
                          size="sm"
                          variant="danger"
                          loading={isBusy && transitionMutation.variables?.status === ORDER_STATUS.CANCELLED}
                          onClick={() =>
                            transitionMutation.mutate({
                              orderId: order.id,
                              status: ORDER_STATUS.CANCELLED,
                            })
                          }
                        >
                          Cancel
                        </Button>
                      ) : null}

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
          )}
        </CardBody>
      </Card>
    </div>
  );
}
