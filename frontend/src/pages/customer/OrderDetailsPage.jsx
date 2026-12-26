import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Bot, Copy, CreditCard, MapPin, RefreshCw, XCircle } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { orderService } from '../../services/orderService';
import { ORDER_STATUS, PAYMENT_STATUS, ROLES } from '../../constants';
import { canCustomerPayOrder, getPaymentActionLabel } from '../../utils/paymentFlow';
import { formatCurrency, formatDateTime, getErrorMessage } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button } from '../../components/common/Button';
import { SkeletonCard } from '../../components/common/Skeleton';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { OrderStepper } from '../../components/orders/OrderStepper';
import { DeliveryMap } from '../../components/maps/LazyDeliveryMap';

function getLegalActions(order, user) {
  if (!order || !user) return [];
  const actions = [];
  const { status, paymentStatus, riderId, customerId } = order;

  if (user.role === ROLES.RESTAURANT || user.role === ROLES.ADMIN) {
    if (status === ORDER_STATUS.PLACED) {
      actions.push({
        status: ORDER_STATUS.ACCEPTED,
        label: 'Accept Order',
        variant: 'primary',
        disabled: paymentStatus !== PAYMENT_STATUS.PAID,
        hint: paymentStatus !== PAYMENT_STATUS.PAID ? 'Payment must be PAID before acceptance.' : null,
      });
    }
    if (status === ORDER_STATUS.ACCEPTED) {
      actions.push({
        status: ORDER_STATUS.READY,
        label: 'Mark Ready for Pickup',
        variant: 'primary',
        hint: 'Enqueues async BullMQ rider dispatch.',
      });
    }
  }

  if (user.role === ROLES.RIDER || user.role === ROLES.ADMIN) {
    const isAssigned = user.role === ROLES.ADMIN || (riderId && String(riderId) === String(user.id));
    if (status === ORDER_STATUS.READY && isAssigned) {
      actions.push({
        status: ORDER_STATUS.PICKED_UP,
        label: 'Mark Picked Up',
        variant: 'primary',
      });
    }
    if (status === ORDER_STATUS.PICKED_UP && isAssigned) {
      actions.push({
        status: ORDER_STATUS.DELIVERED,
        label: 'Mark Delivered',
        variant: 'success',
      });
    }
  }

  const canCancel =
    (user.role === ROLES.CUSTOMER &&
      status === ORDER_STATUS.PLACED &&
      String(customerId) === String(user.id)) ||
    (user.role === ROLES.RESTAURANT &&
      (status === ORDER_STATUS.PLACED || status === ORDER_STATUS.ACCEPTED)) ||
    (user.role === ROLES.ADMIN &&
      (status === ORDER_STATUS.PLACED ||
        status === ORDER_STATUS.ACCEPTED ||
        status === ORDER_STATUS.READY));

  if (canCancel) {
    actions.push({
      status: ORDER_STATUS.CANCELLED,
      label: 'Cancel Order',
      variant: 'danger',
      requiresConfirm: true,
    });
  }

  return actions;
}

export function OrderDetailsPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const {
    data: order,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['order', id],
    queryFn: ({ signal }) => orderService.getOrderById(id, { signal }),
    enabled: Boolean(id),
    retry: 1,
  });

  const statusMutation = useMutation({
    mutationFn: ({ status, reason }) => orderService.updateOrderStatus(id, { status, reason }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['order', id], updated);
      toast.success(`Order updated to ${updated.status}`);
      setCancelOpen(false);
      setCancelReason('');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Unable to update order status'));
    },
  });

  const copyText = async (value, label) => {
    await navigator.clipboard?.writeText(value);
    toast.success(`${label} copied`);
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (isError) {
    return (
      <Card>
        <CardBody className="space-y-4 py-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
            <XCircle className="h-7 w-7" />
          </div>
          <h2 className="font-display text-lg font-bold text-ink-900">Unable to load order</h2>
          <p className="text-sm text-ink-600">{getErrorMessage(error)}</p>
          <div className="flex justify-center gap-2">
            <Button variant="secondary" onClick={() => navigate(-1)}>
              <ArrowLeft className="h-4 w-4" /> Go Back
            </Button>
            <Button onClick={() => refetch()}>Retry</Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  const actions = getLegalActions(order, user);
  const canTrackOrAsk = user?.role === ROLES.CUSTOMER || user?.role === ROLES.ADMIN;
  const canPayOrder = canCustomerPayOrder(order, user);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 transition hover:text-ink-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
              Order Details
            </h1>
            <StatusBadge status={order.status} />
            <StatusBadge status={order.paymentStatus} />
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-ink-500">
            <code className="rounded-lg bg-cream-200/70 px-2 py-0.5 font-mono text-ink-700">
              {order.id}
            </code>
            <button
              type="button"
              onClick={() => copyText(order.id, 'Order ID')}
              className="rounded-lg p-1 text-ink-500 transition hover:bg-cream-200 hover:text-ink-900"
              aria-label="Copy Order ID"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPayOrder ? (
            <Link to={`/orders/${order.id}/pay`}>
              <Button size="sm">
                <CreditCard className="h-3.5 w-3.5" /> {getPaymentActionLabel(order.paymentStatus)}
              </Button>
            </Link>
          ) : null}
          <Button variant="secondary" size="sm" onClick={() => refetch()} loading={isFetching}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          {canTrackOrAsk ? (
            <>
              <Link to={`/tracking/${order.id}`}>
                <Button variant="secondary" size="sm">
                  <MapPin className="h-3.5 w-3.5" /> Live Track
                </Button>
              </Link>
              <Link to={`/support?orderId=${encodeURIComponent(order.id)}`}>
                <Button variant={canPayOrder ? 'secondary' : 'primary'} size="sm">
                  <Bot className="h-3.5 w-3.5" /> Ask AI Support
                </Button>
              </Link>
            </>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader title="Order Lifecycle" subtitle="Actual backend state machine progress." />
        <CardBody className="space-y-4">
          <OrderStepper status={order.status} />
          {actions.length > 0 ? (
            <div className="flex flex-wrap items-start gap-2.5 border-t border-cream-200 pt-4">
              {actions.map((action) => (
                <div key={action.status} className="flex flex-col gap-1">
                  <Button
                    variant={action.variant}
                    disabled={action.disabled || statusMutation.isPending}
                    loading={
                      statusMutation.isPending && statusMutation.variables?.status === action.status
                    }
                    onClick={() =>
                      action.requiresConfirm
                        ? setCancelOpen(true)
                        : statusMutation.mutate({ status: action.status })
                    }
                  >
                    {action.label}
                  </Button>
                  {action.hint ? (
                    <span className="text-[11px] text-ink-500">{action.hint}</span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card>
            <CardHeader
              title="Order Items"
              subtitle="Server-verified prices from the restaurant menu."
            />
            <CardBody className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-cream-200 bg-cream-50/80 text-xs font-semibold uppercase tracking-wide text-ink-500">
                    <tr>
                      <th className="px-5 py-3">Item</th>
                      <th className="px-5 py-3 text-right">Qty</th>
                      <th className="px-5 py-3 text-right">Unit Price</th>
                      <th className="px-5 py-3 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-100">
                    {(order.items || []).map((item) => (
                      <tr key={item.itemId}>
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-ink-900">{item.name}</p>
                          <p className="font-mono text-[11px] text-ink-500">{item.itemId}</p>
                        </td>
                        <td className="px-5 py-3.5 text-right text-ink-700">{item.quantity}</td>
                        <td className="px-5 py-3.5 text-right text-ink-700">
                          {formatCurrency(item.price)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-semibold text-ink-900">
                          {formatCurrency(item.subtotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-cream-200 bg-cream-50/80">
                    <tr>
                      <td
                        colSpan={3}
                        className="px-5 py-3.5 text-right text-sm font-semibold text-ink-700"
                      >
                        Total (Backend Calculated)
                      </td>
                      <td className="px-5 py-3.5 text-right font-display text-lg font-extrabold text-ink-900">
                        {formatCurrency(order.total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Delivery Map"
              subtitle="Destination coordinates stored on the order."
            />
            <CardBody>
              <DeliveryMap deliveryLocation={order.deliveryLocation} heightClass="h-[280px]" />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Order Summary" />
            <CardBody>
              <dl className="space-y-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-500">Status</dt>
                  <dd>
                    <StatusBadge status={order.status} />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-500">Payment</dt>
                  <dd>
                    <StatusBadge status={order.paymentStatus} />
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-500">Restaurant ID</dt>
                  <dd className="truncate font-mono text-xs text-ink-800">{order.restaurantId}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-500">Customer ID</dt>
                  <dd className="truncate font-mono text-xs text-ink-800">{order.customerId}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-500">Assigned Rider</dt>
                  <dd className="truncate font-mono text-xs text-ink-800">
                    {order.riderId || 'Not assigned yet'}
                  </dd>
                </div>
                {order.deliveryLocation?.address ? (
                  <div className="border-t border-cream-200 pt-3">
                    <dt className="text-xs font-medium text-ink-500">Delivery Address</dt>
                    <dd className="mt-1 text-xs font-semibold text-ink-800">
                      {order.deliveryLocation.address}
                    </dd>
                  </div>
                ) : null}
                {order.cancellationReason ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                    <strong>Cancellation reason:</strong> {order.cancellationReason}
                  </div>
                ) : null}
                <div className="border-t border-cream-200 pt-3 text-xs text-ink-500">
                  <p>Created: {formatDateTime(order.createdAt)}</p>
                  <p className="mt-1">Updated: {formatDateTime(order.updatedAt)}</p>
                </div>
              </dl>
            </CardBody>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this order?"
        message="This transitions the order to CANCELLED according to backend cancellation rules."
        confirmLabel="Confirm Cancellation"
        loading={statusMutation.isPending}
        onCancel={() => {
          setCancelOpen(false);
          setCancelReason('');
        }}
        onConfirm={() =>
          statusMutation.mutate({
            status: ORDER_STATUS.CANCELLED,
            reason: cancelReason.trim() || 'Cancelled via Tomato Live dashboard',
          })
        }
      >
        <label htmlFor="cancel-reason" className="block text-xs font-semibold text-ink-700">
          Cancellation reason (optional)
        </label>
        <textarea
          id="cancel-reason"
          rows={2}
          maxLength={300}
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder="e.g. Changed delivery plan"
          className="mt-1.5 w-full rounded-xl border border-cream-200 bg-cream-50/50 px-3 py-2 text-sm text-ink-900 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
        />
      </ConfirmDialog>
    </div>
  );
}
