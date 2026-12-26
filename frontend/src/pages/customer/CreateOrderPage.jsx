import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertCircle, ArrowLeft, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { IS_API_URL_MISSING_IN_PROD } from '../../constants';
import { formatCurrency, generateIdempotencyKey, getErrorMessage } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { DeliveryMap } from '../../components/maps/LazyDeliveryMap';

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

const createOrderSchema = z.object({
  restaurantId: z.string().trim().regex(objectIdRegex, 'Enter a valid 24-character Restaurant ID'),
  items: z
    .array(
      z.object({
        itemId: z.string().trim().min(1, 'itemId is required'),
        quantity: z.coerce
          .number()
          .int('Quantity must be an integer')
          .min(1, 'Min quantity is 1')
          .max(50, 'Max quantity is 50'),
      })
    )
    .min(1, 'Add at least one menu item'),
  lat: z.coerce.number().min(-90, 'Min -90').max(90, 'Max 90'),
  lng: z.coerce.number().min(-180, 'Min -180').max(180, 'Max 180'),
  address: z.string().trim().max(300).optional(),
});

export function CreateOrderPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addOrder } = useSessionOrders();
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [lastResult, setLastResult] = useState(null);
  const [submitError, setSubmitError] = useState(null);

  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(createOrderSchema),
    defaultValues: {
      restaurantId: '',
      items: [{ itemId: 'item_1', quantity: 1 }],
      lat: 17.493,
      lng: 78.399,
      address: '',
    },
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const lat = Number(watch('lat'));
  const lng = Number(watch('lng'));
  const validCoords =
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

  const onInvalid = (validationErrors) => {
    const failedFields = Object.keys(validationErrors || {});
    const message =
      validationErrors?.restaurantId?.message ||
      validationErrors?.items?.message ||
      validationErrors?.lat?.message ||
      validationErrors?.lng?.message ||
      'Please fix the highlighted order form errors before submitting.';

    // Safe diagnostic log: never logs JWTs, credentials, or secrets.
    console.warn('[Tomato Live Order Form] validation blocked submit', { failedFields });
    setSubmitError(message);
    toast.error(message);
  };

  const onSubmit = async (values) => {
    setSubmitError(null);
    // Safe diagnostic log: never logs JWTs, credentials, or secrets.
    console.info('[Tomato Live Order Form] submitting order', {
      restaurantId: values.restaurantId,
      itemCount: values.items.length,
      idempotencyKey,
    });

    try {
      const { order, replayed } = await orderService.createOrder({
        restaurantId: values.restaurantId,
        items: values.items,
        deliveryLocation: {
          lat: values.lat,
          lng: values.lng,
          ...(values.address ? { address: values.address } : {}),
        },
        idempotencyKey,
      });

      queryClient.setQueryData(['order', order.id], order);
      queryClient.invalidateQueries({ queryKey: ['order', order.id] });
      queryClient.invalidateQueries({ queryKey: ['orders-history'] });
      addOrder(order.id);
      setLastResult({ order, replayed });

      if (replayed) {
        toast.info(`Idempotent replay: returned original order ${order.id}`);
      } else {
        toast.success(`Order placed! Backend total: ${formatCurrency(order.total)}`);
      }
    } catch (error) {
      const message = getErrorMessage(error, 'Failed to create order');
      setSubmitError(message);
      toast.error(message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Create Order (Manual ID Mode)</h1>
          <p className="text-sm text-slate-500">
            Advanced form submitting raw IDs directly to{' '}
            <code className="font-mono text-xs">POST /api/orders</code> with backend-calculated
            totals and an <code className="font-mono text-xs">Idempotency-Key</code>.
          </p>
        </div>
        <Link to="/customer/restaurants">
          <Button variant="secondary" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" /> Browse Restaurants
          </Button>
        </Link>
      </div>

      {IS_API_URL_MISSING_IN_PROD ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Production API URL is not configured</p>
            <p className="mt-0.5 text-xs">
              Set <code className="font-mono">VITE_API_BASE_URL</code> in Vercel Project Settings
              and trigger a fresh redeploy so orders are sent to your Render backend instead of
              failing locally.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Order Details"
            subtitle="Prices and totals are always computed by the backend from the Restaurant menu."
          />
          <CardBody>
            <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-5" noValidate>
              {submitError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              ) : null}
              <div>
                <label htmlFor="restaurantId" className="block text-xs font-semibold text-slate-700">
                  Restaurant ID (MongoDB ObjectId)
                </label>
                <input
                  id="restaurantId"
                  type="text"
                  {...register('restaurantId')}
                  placeholder="e.g. 676c1234abcd5678ef900001"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                />
                {errors.restaurantId ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.restaurantId.message}</p>
                ) : null}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Menu Items</label>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => append({ itemId: '', quantity: 1 })}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Item
                  </Button>
                </div>

                {fields.map((field, index) => (
                  <div key={field.id} className="flex items-start gap-2">
                    <div className="flex-1">
                      <input
                        {...register(`items.${index}.itemId`)}
                        placeholder="itemId (e.g. item_1)"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                      />
                      {errors.items?.[index]?.itemId ? (
                        <p className="mt-1 text-xs text-rose-600">
                          {errors.items[index].itemId.message}
                        </p>
                      ) : null}
                    </div>
                    <div className="w-24">
                      <input
                        type="number"
                        min={1}
                        max={50}
                        aria-label={`Quantity for item ${index + 1}`}
                        {...register(`items.${index}.quantity`)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                      />
                      {errors.items?.[index]?.quantity ? (
                        <p className="mt-1 text-xs text-rose-600">
                          {errors.items[index].quantity.message}
                        </p>
                      ) : null}
                    </div>
                    {fields.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="mt-0.5 text-rose-600 hover:bg-rose-50"
                        onClick={() => remove(index)}
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="lat" className="block text-xs font-semibold text-slate-700">
                    Delivery Latitude
                  </label>
                  <input
                    id="lat"
                    type="number"
                    step="any"
                    {...register('lat')}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                  />
                  {errors.lat ? (
                    <p className="mt-1 text-xs text-rose-600">{errors.lat.message}</p>
                  ) : null}
                </div>
                <div>
                  <label htmlFor="lng" className="block text-xs font-semibold text-slate-700">
                    Delivery Longitude
                  </label>
                  <input
                    id="lng"
                    type="number"
                    step="any"
                    {...register('lng')}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                  />
                  {errors.lng ? (
                    <p className="mt-1 text-xs text-rose-600">{errors.lng.message}</p>
                  ) : null}
                </div>
              </div>

              <div>
                <label htmlFor="address" className="block text-xs font-semibold text-slate-700">
                  Delivery Address (optional)
                </label>
                <input
                  id="address"
                  type="text"
                  {...register('address')}
                  placeholder="Hitech City, Hyderabad"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                />
              </div>

              <div className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Idempotency-Key Header
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs text-slate-800">
                      {idempotencyKey}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setIdempotencyKey(generateIdempotencyKey())}
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> New Key
                  </Button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Submitting twice with the same key and payload safely replays the original order.
                </p>
              </div>

              <Button type="submit" loading={isSubmitting} size="lg" className="w-full">
                {isSubmitting ? 'Creating Order…' : 'Place Order'}
              </Button>
            </form>
          </CardBody>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Destination Preview" subtitle="Verified map coordinates." />
            <CardBody>
              <DeliveryMap
                deliveryLocation={validCoords ? { lat, lng, address: watch('address') } : null}
                heightClass="h-[260px]"
              />
            </CardBody>
          </Card>

          {lastResult ? (
            <Card className="border-emerald-200 bg-emerald-50/40">
              <CardHeader
                title={lastResult.replayed ? 'Idempotent Replay Returned' : 'Order Created'}
                subtitle={`Status: ${lastResult.order.status}`}
              />
              <CardBody className="space-y-3 text-sm">
                <p>
                  <strong>Order ID:</strong>{' '}
                  <code className="font-mono text-xs">{lastResult.order.id}</code>
                </p>
                <p>
                  <strong>Backend Total:</strong> {formatCurrency(lastResult.order.total)}
                </p>
                <p>
                  <strong>Payment Status:</strong> {lastResult.order.paymentStatus}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="sm"
                    onClick={() => navigate(`/orders/${lastResult.order.id}`)}
                  >
                    View Order
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate(`/tracking/${lastResult.order.id}`)}
                  >
                    Live Track
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setLastResult(null);
                      setSubmitError(null);
                      setIdempotencyKey(generateIdempotencyKey());
                    }}
                  >
                    Create Another
                  </Button>
                </div>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
