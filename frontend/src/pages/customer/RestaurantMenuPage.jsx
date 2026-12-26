import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { restaurantService } from '../../services/restaurantService';
import { orderService } from '../../services/orderService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import {
  addCartItem,
  getCartItemCount,
  getCartSubtotal,
  MAX_ITEM_QUANTITY,
  removeCartItem,
  toOrderItemsPayload,
  updateCartQuantity,
} from '../../utils/cart';
import { formatCurrency, generateIdempotencyKey, getErrorMessage } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { SkeletonCard } from '../../components/common/Skeleton';
import { DeliveryMap } from '../../components/maps/LazyDeliveryMap';

export function RestaurantMenuPage() {
  const { id: restaurantId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addOrder } = useSessionOrders();

  const [cart, setCart] = useState([]);
  const [lat, setLat] = useState('17.493');
  const [lng, setLng] = useState('78.399');
  const [address, setAddress] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [lastResult, setLastResult] = useState(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['restaurant-menu', restaurantId],
    queryFn: ({ signal }) => restaurantService.getRestaurantMenu(restaurantId, { signal }),
    enabled: Boolean(restaurantId),
    retry: 1,
  });

  const restaurant = data?.restaurant;
  const menu = data?.menu || [];
  const itemCount = getCartItemCount(cart);
  const estimatedSubtotal = getCartSubtotal(cart);

  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  const validCoords =
    lat.trim() !== '' &&
    lng.trim() !== '' &&
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    Math.abs(parsedLat) <= 90 &&
    Math.abs(parsedLng) <= 180;

  const getQtyInCart = (itemId) => cart.find((c) => c.itemId === itemId)?.quantity || 0;

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    setSubmitError(null);

    if (cart.length === 0) {
      const msg = 'Add at least one item to your cart before placing an order.';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    if (!validCoords) {
      const msg = 'Enter valid delivery coordinates (lat: -90..90, lng: -180..180).';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    setIsSubmitting(true);
    try {
      const { order, replayed } = await orderService.createOrder({
        restaurantId,
        items: toOrderItemsPayload(cart),
        deliveryLocation: {
          lat: parsedLat,
          lng: parsedLng,
          ...(address.trim() ? { address: address.trim() } : {}),
        },
        idempotencyKey,
      });

      queryClient.setQueryData(['order', order.id], order);
      queryClient.invalidateQueries({ queryKey: ['order', order.id] });
      queryClient.invalidateQueries({ queryKey: ['orders-history'] });
      addOrder(order.id);
      setLastResult({ order, replayed });
      setCart([]);
      // Rotate key after clearing the cart so a subsequent new order never collides with the previous key.
      setIdempotencyKey(generateIdempotencyKey());

      if (replayed) {
        toast.info(`Idempotent replay: returned original order ${order.id}`);
      } else {
        toast.success(`Order placed! Backend total: ${formatCurrency(order.total)}`);
      }
    } catch (err) {
      const msg = getErrorMessage(err, 'Failed to place order');
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCard />
        <div className="grid gap-4 sm:grid-cols-2">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }

  if (isError || !restaurant) {
    return (
      <Card>
        <CardBody className="space-y-4 py-10 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="text-lg font-semibold text-slate-900">Unable to load restaurant menu</h1>
          <p className="text-sm text-slate-600">{getErrorMessage(error)}</p>
          <div className="flex justify-center gap-2">
            <Link to="/customer/restaurants">
              <Button variant="secondary">
                <ArrowLeft className="h-4 w-4" /> Back to Restaurants
              </Button>
            </Link>
            <Button onClick={() => refetch()}>Retry</Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/customer/restaurants"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> All Restaurants
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">{restaurant.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Open for orders
            </span>
            <span>{menu.length} menu items</span>
            {restaurant.location ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" />
                {restaurant.location.lat.toFixed(4)}, {restaurant.location.lng.toFixed(4)}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {lastResult ? (
        <Card className="border-emerald-200 bg-emerald-50/60">
          <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
              <div className="space-y-0.5 text-sm">
                <p className="font-bold text-emerald-900">
                  {lastResult.replayed ? 'Idempotent Replay Returned' : 'Order Placed Successfully!'}
                </p>
                <p className="text-xs text-emerald-800">
                  Order ID: <code className="font-mono font-semibold">{lastResult.order.id}</code> •
                  Status: <strong>{lastResult.order.status}</strong> • Backend Total:{' '}
                  <strong>{formatCurrency(lastResult.order.total)}</strong> • Payment:{' '}
                  <strong>{lastResult.order.paymentStatus}</strong>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => navigate(`/orders/${lastResult.order.id}`)}>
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
                  setIdempotencyKey(generateIdempotencyKey());
                }}
              >
                Order Again
              </Button>
            </div>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Menu items */}
        <div className="space-y-4 lg:col-span-3">
          <Card>
            <CardHeader
              title="Menu"
              subtitle="Add items to your cart. Prices are always verified on the backend."
            />
            <CardBody>
              {menu.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  This restaurant has no menu items yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {menu.map((item) => {
                    const qty = getQtyInCart(item.itemId);
                    const available = item.isAvailable !== false;

                    return (
                      <div
                        key={item.itemId}
                        className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div
                            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                              available
                                ? 'bg-tomato-50 text-tomato-600'
                                : 'bg-slate-100 text-slate-400'
                            }`}
                          >
                            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p
                              className={`truncate text-sm font-semibold ${
                                available ? 'text-slate-900' : 'text-slate-400 line-through'
                              }`}
                            >
                              {item.name}
                            </p>
                            <div className="mt-0.5 flex items-center gap-2 text-xs">
                              <span className="font-bold text-slate-800">
                                {formatCurrency(item.price)}
                              </span>
                              {!available ? (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                  Unavailable
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {!available ? (
                            <Button variant="secondary" size="sm" disabled>
                              Sold Out
                            </Button>
                          ) : qty === 0 ? (
                            <Button
                              size="sm"
                              onClick={() => {
                                setCart((prev) => addCartItem(prev, item));
                                setSubmitError(null);
                              }}
                            >
                              <Plus className="h-3.5 w-3.5" /> Add
                            </Button>
                          ) : (
                            <div className="inline-flex items-center rounded-lg border border-tomato-200 bg-tomato-50">
                              <button
                                type="button"
                                aria-label={`Decrease quantity of ${item.name}`}
                                onClick={() =>
                                  setCart((prev) => updateCartQuantity(prev, item.itemId, qty - 1))
                                }
                                className="p-1.5 text-tomato-700 hover:bg-tomato-100"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="min-w-[28px] text-center text-xs font-bold text-tomato-800">
                                {qty}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase quantity of ${item.name}`}
                                disabled={qty >= MAX_ITEM_QUANTITY}
                                onClick={() =>
                                  setCart((prev) => updateCartQuantity(prev, item.itemId, qty + 1))
                                }
                                className="p-1.5 text-tomato-700 hover:bg-tomato-100 disabled:opacity-40"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Delivery Map Preview" subtitle="Confirm your delivery drop pin." />
            <CardBody>
              <DeliveryMap
                restaurantLocation={restaurant.location}
                deliveryLocation={
                  validCoords ? { lat: parsedLat, lng: parsedLng, address } : null
                }
                heightClass="h-[240px]"
              />
            </CardBody>
          </Card>
        </div>

        {/* Sticky Cart & Checkout */}
        <div className="lg:col-span-2">
          <div className="lg:sticky lg:top-20">
            <Card>
              <CardHeader
                title={`Your Cart (${itemCount})`}
                subtitle={restaurant.name}
                action={
                  cart.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setCart([])}
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Clear
                    </button>
                  ) : null
                }
              />
              <CardBody>
                <form onSubmit={handlePlaceOrder} className="space-y-4">
                  {cart.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">
                      <ShoppingBag className="mx-auto h-7 w-7 text-slate-300" />
                      <p className="mt-2 text-xs font-medium text-slate-500">
                        Your cart is empty. Add items from the menu to get started.
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {cart.map((entry) => (
                        <li
                          key={entry.itemId}
                          className="flex items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-slate-800">{entry.name}</p>
                            <p className="text-slate-500">
                              {formatCurrency(entry.unitPrice)} × {entry.quantity}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Remove one ${entry.name}`}
                              onClick={() =>
                                setCart((prev) =>
                                  updateCartQuantity(prev, entry.itemId, entry.quantity - 1)
                                )
                              }
                              className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-5 text-center font-semibold">{entry.quantity}</span>
                            <button
                              type="button"
                              aria-label={`Add one ${entry.name}`}
                              disabled={entry.quantity >= MAX_ITEM_QUANTITY}
                              onClick={() =>
                                setCart((prev) =>
                                  updateCartQuantity(prev, entry.itemId, entry.quantity + 1)
                                )
                              }
                              className="rounded border border-slate-200 p-1 hover:bg-slate-100 disabled:opacity-40"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${entry.name}`}
                              onClick={() => setCart((prev) => removeCartItem(prev, entry.itemId))}
                              className="ml-1 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-600">Estimated Subtotal</span>
                      <span className="font-bold text-slate-900">
                        {formatCurrency(estimatedSubtotal)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Final total is calculated securely on the backend from database menu records.
                    </p>
                  </div>

                  <div className="space-y-2.5 border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-slate-700">Delivery Location</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="cart-lat" className="block text-[11px] text-slate-500">
                          Latitude
                        </label>
                        <input
                          id="cart-lat"
                          type="number"
                          step="any"
                          value={lat}
                          onChange={(e) => setLat(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-tomato-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="cart-lng" className="block text-[11px] text-slate-500">
                          Longitude
                        </label>
                        <input
                          id="cart-lng"
                          type="number"
                          step="any"
                          value={lng}
                          onChange={(e) => setLng(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-tomato-500 focus:outline-none"
                        />
                      </div>
                    </div>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Address (optional, e.g. Hitech City)"
                      aria-label="Delivery address"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-tomato-500 focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Idempotency-Key
                        </p>
                        <p className="truncate font-mono text-[11px] text-slate-700">
                          {idempotencyKey}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setIdempotencyKey(generateIdempotencyKey())}
                        title="Generate new idempotency key"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {submitError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{submitError}</span>
                    </div>
                  ) : null}

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    loading={isSubmitting}
                    disabled={cart.length === 0 || isSubmitting}
                  >
                    {isSubmitting
                      ? 'Placing Order…'
                      : `Place Order${itemCount > 0 ? ` (${itemCount})` : ''}`}
                  </Button>
                </form>
              </CardBody>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
