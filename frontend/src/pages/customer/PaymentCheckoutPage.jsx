import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Info,
  MapPin,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { orderService } from '../../services/orderService';
import { paymentService } from '../../services/paymentService';
import { PAYMENT_STATUS } from '../../constants';
import {
  classifyPaymentError,
  formatSessionExpiry,
  isSessionPaid,
} from '../../utils/paymentFlow';
import { formatCurrency, getErrorMessage } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SkeletonCard } from '../../components/common/Skeleton';

export function PaymentCheckoutPage() {
  const { id: orderId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [session, setSession] = useState(null);
  const [sessionError, setSessionError] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoInitiatedRef = useRef(false);

  const orderQuery = useQuery({
    queryKey: ['order', orderId],
    queryFn: ({ signal }) => orderService.getOrderById(orderId, { signal }),
    enabled: Boolean(orderId),
    retry: 1,
  });

  const order = orderQuery.data;

  const initSessionMutation = useMutation({
    mutationFn: () => paymentService.createSession(orderId),
    onSuccess: (created) => {
      setSession(created);
      setSessionError(null);
      setNowMs(Date.now());
    },
    onError: (err) => {
      const classified = classifyPaymentError(err);
      setSessionError(classified);
      if (classified.kind === 'ALREADY_PAID') {
        queryClient.invalidateQueries({ queryKey: ['order', orderId] });
      }
    },
  });

  const completeMutation = useMutation({
    mutationFn: ({ sessionId, outcome }) => paymentService.completeSession(sessionId, outcome),
    onSuccess: async (result) => {
      setSession(result.session);
      setSessionError(null);
      await queryClient.invalidateQueries({ queryKey: ['order', orderId] });
      await orderQuery.refetch();
      queryClient.invalidateQueries({ queryKey: ['orders-history'] });
      if (result.paymentStatus === PAYMENT_STATUS.PAID) {
        toast.success(
          result.duplicate
            ? 'Payment already verified — order is PAID.'
            : 'Mock payment verified via signed webhook! Restaurant can now accept.'
        );
      } else {
        toast.error('Simulated payment failed. You can retry with a new payment session.');
      }
    },
    onError: async (err) => {
      const classified = classifyPaymentError(err);
      setSessionError(classified);
      toast.error(classified.message);
      await queryClient.invalidateQueries({ queryKey: ['order', orderId] });
      orderQuery.refetch();
    },
  });

  // Reset local session state if the user navigates directly between different order /pay routes.
  useEffect(() => {
    setSession(null);
    setSessionError(null);
    autoInitiatedRef.current = false;
  }, [orderId]);

  // Automatically create/reuse a MOCK_GATEWAY session once for eligible unpaid orders.
  useEffect(() => {
    if (
      order &&
      order.status === 'PLACED' &&
      order.paymentStatus !== PAYMENT_STATUS.PAID &&
      !session &&
      !sessionError &&
      !autoInitiatedRef.current &&
      !initSessionMutation.isPending
    ) {
      autoInitiatedRef.current = true;
      initSessionMutation.mutate();
    }
  }, [order, session, sessionError, initSessionMutation]);

  // Live session expiry ticker while session is active.
  useEffect(() => {
    if (!session || session.status !== 'CREATED') return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [session]);

  const handleRetryPayment = () => {
    setSession(null);
    setSessionError(null);
    initSessionMutation.mutate();
  };

  if (orderQuery.isLoading) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (orderQuery.isError || !order) {
    return (
      <Card className="mx-auto max-w-2xl">
        <CardBody className="space-y-4 py-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
            <XCircle className="h-7 w-7" />
          </div>
          <h1 className="font-display text-xl font-bold text-ink-900">Unable to load order</h1>
          <p className="text-sm text-ink-600">{getErrorMessage(orderQuery.error)}</p>
          <div className="flex justify-center gap-2">
            <Button variant="secondary" onClick={() => navigate(-1)}>
              <ArrowLeft className="h-4 w-4" /> Go Back
            </Button>
            <Button onClick={() => orderQuery.refetch()}>Retry</Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  const paid = isSessionPaid(order, session);
  const failed =
    !paid && (session?.status === 'FAILED' || order.paymentStatus === PAYMENT_STATUS.FAILED);
  const sessionExpired =
    session?.status === 'EXPIRED' ||
    sessionError?.kind === 'SESSION_EXPIRED' ||
    (session?.status === 'CREATED' && new Date(session.expiresAt).getTime() <= nowMs);
  const canCompleteActiveSession =
    !paid &&
    session?.status === 'CREATED' &&
    !sessionExpired &&
    order.status === 'PLACED' &&
    sessionError?.kind !== 'DEMO_DISABLED';
  const busy = initSessionMutation.isPending || completeMutation.isPending;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <button
          type="button"
          onClick={() => navigate(`/orders/${order.id}`)}
          className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 transition hover:text-ink-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Order Details
        </button>
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
          <CreditCard className="h-3.5 w-3.5" /> MOCK_GATEWAY Checkout
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Complete Payment
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Demo checkout processed through Tomato Live&apos;s server-side HMAC-SHA256 webhook
          pipeline.
        </p>
      </div>

      {/* Prominent Demo Banner */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-saffron-200 bg-saffron-50/80 p-4 text-xs text-ink-800"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-saffron-600" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold text-ink-900">
            Assessment Demo Only — No Real Money Charged.
          </p>
          <p className="leading-relaxed text-ink-600">
            Provider: <strong className="font-mono">MOCK_GATEWAY</strong>. Simulated outcomes are
            signed server-side using the backend webhook secret (never exposed to your browser) and
            verified through{' '}
            <code className="rounded bg-white/80 px-1 py-0.5 font-mono text-[11px] ring-1 ring-saffron-200">
              verifyWebhookSignature
            </code>{' '}
            before updating order payment status.
          </p>
        </div>
      </div>

      {/* Order & Payment Summary */}
      <Card>
        <CardHeader
          title="Payment Summary"
          subtitle="Amount is strictly calculated and verified on the backend."
          action={<StatusBadge status={paid ? PAYMENT_STATUS.PAID : order.paymentStatus} />}
        />
        <CardBody className="space-y-4">
          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-500">Order ID</dt>
              <dd className="rounded-lg bg-cream-100 px-2 py-0.5 font-mono text-xs font-semibold text-ink-800">
                {order.id}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-500">Order Status</dt>
              <dd>
                <StatusBadge status={order.status} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-500">Payment Provider</dt>
              <dd className="font-mono text-xs font-semibold text-ink-800">MOCK_GATEWAY</dd>
            </div>
            {session ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-500">Session ID</dt>
                  <dd className="truncate font-mono text-xs text-ink-700">{session.sessionId}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-500">Session Status</dt>
                  <dd className="rounded-lg bg-cream-100 px-2 py-0.5 font-mono text-xs font-semibold text-ink-800">
                    {session.status}
                  </dd>
                </div>
                {session.status === 'CREATED' ? (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-500">Session Expires</dt>
                    <dd
                      className={`text-xs font-semibold ${
                        sessionExpired ? 'text-rose-600' : 'text-ink-700'
                      }`}
                    >
                      {formatSessionExpiry(session.expiresAt, nowMs)}
                    </dd>
                  </div>
                ) : null}
              </>
            ) : null}
            <div className="flex items-center justify-between border-t border-cream-200 pt-3">
              <dt className="font-semibold text-ink-900">Amount Due (Server Verified)</dt>
              <dd className="font-display text-2xl font-extrabold text-ink-900">
                {formatCurrency(session?.amount ?? order.total)}
              </dd>
            </div>
          </dl>
        </CardBody>
      </Card>

      {/* State-specific Payment Result / Action Card */}
      {paid ? (
        <Card className="border-emerald-200 bg-emerald-50/70">
          <CardBody className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-emerald-950">
                  Payment Verified (PAID)
                </h2>
                <p className="text-sm text-emerald-900">
                  Your simulated payment was verified through the HMAC-signed webhook pipeline. The
                  restaurant can now accept your order.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to={`/orders/${order.id}`}>
                <Button size="sm">View Order Details</Button>
              </Link>
              <Link to={`/tracking/${order.id}`}>
                <Button variant="secondary" size="sm">
                  <MapPin className="h-3.5 w-3.5" /> Live Track
                </Button>
              </Link>
            </div>
          </CardBody>
        </Card>
      ) : sessionError?.kind === 'DEMO_DISABLED' ? (
        <Card className="border-saffron-200 bg-white">
          <CardBody className="space-y-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-saffron-600" />
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-ink-900">
                  Demo Checkout Disabled on This Server
                </h2>
                <p className="text-xs leading-relaxed text-ink-600">{sessionError.message}</p>
              </div>
            </div>
            <Link to={`/orders/${order.id}`}>
              <Button variant="secondary" size="sm">
                Back to Order Details
              </Button>
            </Link>
          </CardBody>
        </Card>
      ) : order.status !== 'PLACED' ? (
        <Card>
          <CardBody className="space-y-3">
            <p className="text-sm font-semibold text-ink-900">
              Order in status <span className="font-mono">{order.status}</span> cannot accept
              payment.
            </p>
            <Link to={`/orders/${order.id}`}>
              <Button variant="secondary" size="sm">
                View Order Details
              </Button>
            </Link>
          </CardBody>
        </Card>
      ) : sessionExpired ? (
        <Card className="border-saffron-200 bg-saffron-50/60">
          <CardBody className="space-y-3">
            <div className="flex items-start gap-2.5 text-sm text-ink-900">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-saffron-600" />
              <div>
                <p className="font-semibold">Payment session expired</p>
                <p className="mt-0.5 text-xs text-ink-600">
                  Start a new MOCK_GATEWAY session to complete payment for this order.
                </p>
              </div>
            </div>
            <Button onClick={handleRetryPayment} loading={initSessionMutation.isPending}>
              <RefreshCw className="h-4 w-4" /> Start New Payment Session
            </Button>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader
            title={failed ? 'Payment Failed — Retry Available' : 'Simulate Payment Outcome'}
            subtitle={
              failed
                ? 'The restaurant cannot accept this order until payment succeeds.'
                : 'Choose a demonstration outcome below. No real card or bank data is collected.'
            }
          />
          <CardBody className="space-y-4">
            {failed ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800"
              >
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Previous payment attempt failed</p>
                  <p className="mt-0.5">
                    Click <strong>Retry Payment</strong> to create a fresh MOCK_GATEWAY session and
                    try again.
                  </p>
                </div>
              </div>
            ) : null}

            {sessionError && sessionError.kind !== 'DEMO_DISABLED' ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
              >
                {sessionError.message}
              </div>
            ) : null}

            {initSessionMutation.isPending && !session ? (
              <p className="text-sm text-ink-500">Initializing secure payment session…</p>
            ) : canCompleteActiveSession ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Button
                  size="lg"
                  variant="success"
                  disabled={busy}
                  loading={
                    completeMutation.isPending &&
                    completeMutation.variables?.outcome === 'succeeded'
                  }
                  onClick={() =>
                    completeMutation.mutate({
                      sessionId: session.sessionId,
                      outcome: 'succeeded',
                    })
                  }
                  className="w-full"
                >
                  <CheckCircle2 className="h-4 w-4" /> Simulate Successful Payment
                </Button>
                <Button
                  size="lg"
                  variant="danger"
                  disabled={busy}
                  loading={
                    completeMutation.isPending && completeMutation.variables?.outcome === 'failed'
                  }
                  onClick={() =>
                    completeMutation.mutate({
                      sessionId: session.sessionId,
                      outcome: 'failed',
                    })
                  }
                  className="w-full"
                >
                  <XCircle className="h-4 w-4" /> Simulate Failed Payment
                </Button>
              </div>
            ) : (
              <Button onClick={handleRetryPayment} loading={initSessionMutation.isPending}>
                <RefreshCw className="h-4 w-4" /> Retry Payment
              </Button>
            )}

            <p className="flex items-center gap-1.5 text-[11px] text-ink-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Protected by JWT ownership check, atomic session lock, HMAC-SHA256 verification, and
              idempotent webhook processing.
            </p>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
