import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Activity, Database, Package, Search, Server, Zap } from 'lucide-react';
import { healthService } from '../../services/healthService';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { ORDER_STATUS } from '../../constants';
import { computeOrderMetrics, normalizeOrdersPage } from '../../utils/orderHistory';
import { formatCurrency, getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BackendGapNotice } from '../../components/common/BackendGapNotice';
import { Button } from '../../components/common/Button';
import { EmptyState } from '../../components/common/EmptyState';
import { ChartFallback } from '../../components/common/RouteFallback';
import { OrderLookupCard } from '../../components/orders/OrderLookupCard';

const OrderStatusChart = lazy(() => import('../../components/charts/OrderStatusChart'));

export function AdminDashboardPage() {
  const queryClient = useQueryClient();
  const { addOrder } = useSessionOrders();
  const [lookingUp, setLookingUp] = useState(false);

  const { data: health, isError: healthError } = useQuery({
    queryKey: ['backend-health'],
    queryFn: ({ signal }) => healthService.getHealth({ signal }),
    refetchInterval: 15_000,
  });

  const ordersQuery = useQuery({
    queryKey: ['orders-history', 1, 'ADMIN_OVERVIEW'],
    queryFn: ({ signal }) => orderService.listOrders({ page: 1, limit: 50, signal }),
    refetchInterval: 15_000,
  });

  const { orders, pagination } = useMemo(
    () => normalizeOrdersPage(ordersQuery.data, { fallbackPage: 1, fallbackLimit: 50 }),
    [ordersQuery.data]
  );

  const metrics = useMemo(
    () => computeOrderMetrics(orders, pagination.total),
    [orders, pagination.total]
  );

  const chartData = useMemo(() => {
    const byStatus = Object.values(ORDER_STATUS).map((status) => ({
      status: status.replaceAll('_', ' '),
      count: orders.filter((o) => o.status === status).length,
    }));
    return byStatus;
  }, [orders]);

  const handleLookup = async (orderId) => {
    setLookingUp(true);
    try {
      const order = await orderService.getOrderById(orderId);
      queryClient.setQueryData(['order', order.id], order);
      addOrder(order.id);
      toast.success(`Loaded order ${shortId(order.id)}`);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setLookingUp(false);
    }
  };

  const services = health?.payload?.services;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Admin Operations Dashboard</h1>
        <p className="text-sm text-slate-500">
          Live infrastructure diagnostics and real-time order inspection (zero mock metrics).
        </p>
      </div>

      {/* Live Infrastructure Health */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Express API</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {healthError ? 'Offline' : services?.application?.status?.toUpperCase() || '—'}
              </p>
            </div>
            <Server className="h-5 w-5 text-slate-400" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">MongoDB Atlas</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {healthError ? 'Offline' : `${services?.mongodb?.latencyMs ?? '—'} ms`}
              </p>
            </div>
            <Database className="h-5 w-5 text-slate-400" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Redis Cloud</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {healthError ? 'Offline' : `${services?.redis?.latencyMs ?? '—'} ms`}
              </p>
            </div>
            <Zap className="h-5 w-5 text-slate-400" />
          </CardBody>
        </Card>
      </div>

      <BackendGapNotice
        title="Global fleet listing & queue metrics endpoints are not exposed yet"
        endpoint="GET /api/admin/metrics, GET /api/riders"
        description="Orders below are loaded live from GET /api/orders (latest 50 orders; total count reflects the full database). Status breakdown charts reflect the loaded page — no simulated metrics are displayed."
      />

      {ordersQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          <span>{getErrorMessage(ordersQuery.error, 'Failed to load live orders')}</span>
          <Button variant="secondary" size="sm" onClick={() => ordersQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardBody>
            <p className="text-xs font-medium text-slate-500">Total Orders</p>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {ordersQuery.isLoading ? '—' : metrics.total}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-xs font-medium text-slate-500">Pending (PLACED)</p>
            <p className="mt-2 text-2xl font-bold text-sky-700">{metrics.pending}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-xs font-medium text-slate-500">Active Deliveries</p>
            <p className="mt-2 text-2xl font-bold text-amber-700">{metrics.active}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-xs font-medium text-slate-500">Delivered / Cancelled</p>
            <p className="mt-2 text-2xl font-bold text-emerald-700">
              {metrics.completed}{' '}
              <span className="text-base font-medium text-rose-600">/ {metrics.cancelled}</span>
            </p>
          </CardBody>
        </Card>
      </div>

      <OrderLookupCard
        title="Inspect Any Order"
        subtitle="Admin users can inspect, transition, track, or diagnose any order ID."
        onLookup={handleLookup}
        loading={lookingUp}
      />

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Order Status Distribution"
            subtitle="Computed strictly from the latest 50 orders returned by GET /api/orders."
          />
          <CardBody>
            {orders.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No order data loaded"
                description="Look up one or more Order IDs above to populate live status charts."
              />
            ) : (
              <Suspense fallback={<ChartFallback heightClass="h-[260px]" />}>
                <OrderStatusChart data={chartData} />
              </Suspense>
            )}
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Recent Loaded Orders" />
          <CardBody>
            {orders.length === 0 ? (
              <EmptyState
                icon={Package}
                title="Empty"
                description="Loaded orders will appear here."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {orders.slice(0, 6).map((order) => (
                  <li key={order.id} className="flex items-center justify-between gap-2 py-2.5">
                    <Link
                      to={`/orders/${order.id}`}
                      className="font-mono text-xs font-semibold text-tomato-700 hover:underline"
                    >
                      {shortId(order.id)}
                    </Link>
                    <StatusBadge status={order.status} />
                    <span className="text-xs font-semibold text-slate-900">
                      {formatCurrency(order.total)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader title="Rider Fleet Overview" />
          <CardBody>
            <div className="flex items-center gap-3 text-sm text-slate-600">
              <Search className="h-4 w-4 text-slate-400" />
              <span>
                Available / Busy rider counts require a fleet endpoint (
                <code className="font-mono text-xs">GET /api/riders</code>).
              </span>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Dispatch Queue Monitoring" />
          <CardBody>
            <div className="flex items-center gap-3 text-sm text-slate-600">
              <Activity className="h-4 w-4 text-slate-400" />
              <span>BullMQ queue metrics are not yet exposed over HTTP. Workers run independently.</span>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
