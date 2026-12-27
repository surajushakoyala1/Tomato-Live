import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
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
import { getPostOrderRedirectPath } from '../../utils/paymentFlow';
import { resolveCheckoutAuthAction } from '../../utils/publicBrowse';
import { getCuisineTag, getMenuItemImage, getRestaurantImage } from '../../utils/foodImages';
import { cn, formatCurrency, generateIdempotencyKey, getErrorMessage } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { SkeletonCard } from '../../components/common/Skeleton';
import { FoodImage } from '../../components/common/FoodImage';
import { DeliveryMap } from '../../components/maps/LazyDeliveryMap';

export function RestaurantMenuPage({
  listPath = '/customer/restaurants',
  publicMode = false,
} = {}) {
  const { id: restaurantId } = useParams();
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addOrder } = useSessionOrders();

  const checkoutAuth = resolveCheckoutAuthAction({
    isAuthenticated,
    role: user?.role,
    returnPath: `/customer/restaurants/${restaurantId}`,
  });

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

    if (!checkoutAuth.allowed) {
      if (checkoutAuth.reason === 'LOGIN_REQUIRED' && checkoutAuth.loginUrl) {
        toast.info('Please sign in as a Customer to place your order.');
        navigate(checkoutAuth.loginUrl);
        return;
      }
      setSubmitError(checkoutAuth.message);
      toast.error(checkoutAuth.message);
      return;
    }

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

      const targetPath = getPostOrderRedirectPath(order);
      if (replayed) {
        toast.info(`Idempotent replay: returned original order ${order.id}`);
      } else if (targetPath.endsWith('/pay')) {
        toast.success(
          `Order placed (${formatCurrency(order.total)}). Complete payment to notify the restaurant.`
        );
      } else {
        toast.success(`Order placed! Backend total: ${formatCurrency(order.total)}`);
      }
      navigate(targetPath, { state: { replayed } });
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
      <div className="space-y-5">
        <SkeletonCard withImage />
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
        <CardBody className="space-y-4 py-12 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="font-display text-lg font-bold text-ink-900">
            Unable to load restaurant menu
          </h1>
          <p className="text-sm text-ink-600">{getErrorMessage(error)}</p>
          <div className="flex justify-center gap-2">
            <Link to={listPath}>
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
    <div
      className={cn(
        'space-y-6',
        publicMode && 'mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8'
      )}
    >
      {/* Restaurant Hero Cover */}
      <section className="relative overflow-hidden rounded-3xl shadow-elevated">
        <FoodImage
          src={getRestaurantImage(restaurant.name)}
          alt={restaurant.name}
          priority
          className="h-56 w-full sm:h-64"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900/90 via-ink-900/45 to-ink-900/20" />

        <Link
          to={listPath}
          className="absolute left-5 top-5 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-ink-900 shadow-sm backdrop-blur-sm transition hover:bg-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All Restaurants
        </Link>

        <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-end justify-between gap-4 text-white sm:bottom-6 sm:left-7 sm:right-7">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-saffron-200">
              {getCuisineTag(restaurant.name)}
            </p>
            <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
              {restaurant.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-medium text-cream-100">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/25 px-2.5 py-0.5 text-emerald-100 ring-1 ring-emerald-400/40 backdrop-blur-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-dot" />
                Open for orders
              </span>
              <span>{menu.length} curated items</span>
              {restaurant.location ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {restaurant.location.lat.toFixed(4)}, {restaurant.location.lng.toFixed(4)}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {lastResult ? (
        <Card className="border-emerald-200 bg-emerald-50/80">
          <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div className="space-y-1 text-sm">
                <p className="font-display font-bold text-emerald-900">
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
              {lastResult.order.status === 'PLACED' &&
              lastResult.order.paymentStatus !== 'PAID' ? (
                <Button size="sm" onClick={() => navigate(`/orders/${lastResult.order.id}/pay`)}>
                  Proceed to Payment
                </Button>
              ) : null}
              <Button
                variant={
                  lastResult.order.status === 'PLACED' && lastResult.order.paymentStatus !== 'PAID'
                    ? 'secondary'
                    : 'primary'
                }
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
        {/* Photo-backed Menu Items */}
        <div className="space-y-6 lg:col-span-3">
          <Card>
            <CardHeader
              title="Menu"
              subtitle="Fresh dishes — final prices are always calculated on the backend."
            />
            <CardBody>
              {menu.length === 0 ? (
                <p className="py-8 text-center text-sm text-ink-500">
                  This restaurant has no menu items yet.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {menu.map((item) => {
                    const qty = getQtyInCart(item.itemId);
                    const available = item.isAvailable !== false;

                    return (
                      <div
                        key={item.itemId}
                        className={`group flex flex-col overflow-hidden rounded-2xl border bg-white transition-all duration-200 ${
                          available
                            ? 'border-cream-200 hover:-translate-y-0.5 hover:border-cream-300 hover:shadow-elevated'
                            : 'border-cream-200/70 opacity-75'
                        }`}
                      >
                        <div className="relative">
                          <FoodImage
                            src={getMenuItemImage(item.name, restaurant.name)}
                            alt={item.name}
                            className="aspect-[4/3] w-full"
                            imgClassName={
                              available ? 'group-hover:scale-105' : 'grayscale opacity-70'
                            }
                          />
                          {!available ? (
                            <span className="absolute right-2.5 top-2.5 rounded-full bg-ink-900/80 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cream-50">
                              Sold Out
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                          <div>
                            <p
                              className={`font-display text-sm font-bold leading-snug ${
                                available ? 'text-ink-900' : 'text-ink-400 line-through'
                              }`}
                            >
                              {item.name}
                            </p>
                            <p className="mt-1 text-base font-extrabold text-tomato-600">
                              {formatCurrency(item.price)}
                            </p>
                          </div>

                          <div className="flex justify-end">
                            {!available ? (
                              <Button variant="secondary" size="sm" disabled className="w-full">
                                Unavailable
                              </Button>
                            ) : qty === 0 ? (
                              <Button
                                size="sm"
                                className="w-full"
                                onClick={() => {
                                  setCart((prev) => addCartItem(prev, item));
                                  setSubmitError(null);
                                }}
                              >
                                <Plus className="h-3.5 w-3.5" /> Add to Cart
                              </Button>
                            ) : (
                              <div className="flex w-full items-center justify-between rounded-xl border border-tomato-200 bg-tomato-50 p-1">
                                <button
                                  type="button"
                                  aria-label={`Decrease quantity of ${item.name}`}
                                  onClick={() =>
                                    setCart((prev) =>
                                      updateCartQuantity(prev, item.itemId, qty - 1)
                                    )
                                  }
                                  className="rounded-lg p-1.5 text-tomato-700 transition hover:bg-tomato-100"
                                >
                                  <Minus className="h-4 w-4" />
                                </button>
                                <span className="text-sm font-extrabold text-tomato-800">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Increase quantity of ${item.name}`}
                                  disabled={qty >= MAX_ITEM_QUANTITY}
                                  onClick={() =>
                                    setCart((prev) =>
                                      updateCartQuantity(prev, item.itemId, qty + 1)
                                    )
                                  }
                                  className="rounded-lg p-1.5 text-tomato-700 transition hover:bg-tomato-100 disabled:opacity-40"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Delivery Drop Pin Preview"
              subtitle="Confirm your destination coordinates on the map."
            />
            <CardBody>
              <DeliveryMap
                restaurantLocation={restaurant.location}
                deliveryLocation={
                  validCoords ? { lat: parsedLat, lng: parsedLng, address } : null
                }
                heightClass="h-[260px]"
              />
            </CardBody>
          </Card>
        </div>

        {/* Sticky Cart & Checkout */}
        <div className="lg:col-span-2">
          <div className="lg:sticky lg:top-24">
            <Card className="shadow-elevated">
              <CardHeader
                title={`Your Order (${itemCount})`}
                subtitle={restaurant.name}
                action={
                  cart.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setCart([])}
                      className="text-xs font-semibold text-rose-600 hover:underline"
                    >
                      Clear cart
                    </button>
                  ) : null
                }
              />
              <CardBody>
                <form onSubmit={handlePlaceOrder} className="space-y-4">
                  {cart.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-cream-300 bg-cream-50/70 px-4 py-10 text-center">
                      <ShoppingBag className="mx-auto h-8 w-8 text-cream-400" />
                      <p className="mt-2.5 text-xs font-semibold text-ink-600">
                        Your cart is empty
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-400">
                        Add delicious items from the menu to start checkout.
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-cream-100">
                      {cart.map((entry) => (
                        <li
                          key={entry.itemId}
                          className="flex items-center justify-between gap-2.5 py-3 text-xs"
                        >
                          <FoodImage
                            src={getMenuItemImage(entry.name, restaurant.name)}
                            alt={entry.name}
                            className="h-11 w-11 shrink-0 rounded-xl"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-ink-900">{entry.name}</p>
                            <p className="text-ink-500">
                              {formatCurrency(entry.unitPrice)} × {entry.quantity}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Remove one ${entry.name}`}
                              onClick={() =>
                                setCart((prev) =>
                                  updateCartQuantity(prev, entry.itemId, entry.quantity - 1)
                                )
                              }
                              className="rounded-lg border border-cream-300 bg-cream-50 p-1 text-ink-700 hover:bg-cream-100"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-5 text-center font-bold text-ink-900">
                              {entry.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Add one ${entry.name}`}
                              disabled={entry.quantity >= MAX_ITEM_QUANTITY}
                              onClick={() =>
                                setCart((prev) =>
                                  updateCartQuantity(prev, entry.itemId, entry.quantity + 1)
                                )
                              }
                              className="rounded-lg border border-cream-300 bg-cream-50 p-1 text-ink-700 hover:bg-cream-100 disabled:opacity-40"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${entry.name}`}
                              onClick={() => setCart((prev) => removeCartItem(prev, entry.itemId))}
                              className="ml-0.5 rounded-lg p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="space-y-1.5 rounded-2xl bg-cream-50 p-4 ring-1 ring-cream-200/80">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-ink-600">Estimated Subtotal</span>
                      <span className="font-display text-lg font-extrabold text-ink-900">
                        {formatCurrency(estimatedSubtotal)}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-ink-500">
                      Final total is securely calculated on the backend from database menu records.
                    </p>
                  </div>

                  <div className="space-y-2.5 border-t border-cream-100 pt-3">
                    <p className="text-xs font-bold text-ink-800">Delivery Location</p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="cart-lat" className="block text-[11px] text-ink-500">
                          Latitude
                        </label>
                        <input
                          id="cart-lat"
                          type="number"
                          step="any"
                          value={lat}
                          onChange={(e) => setLat(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-cream-300 bg-cream-50/40 px-3 py-2 text-xs text-ink-900 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                        />
                      </div>
                      <div>
                        <label htmlFor="cart-lng" className="block text-[11px] text-ink-500">
                          Longitude
                        </label>
                        <input
                          id="cart-lng"
                          type="number"
                          step="any"
                          value={lng}
                          onChange={(e) => setLng(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-cream-300 bg-cream-50/40 px-3 py-2 text-xs text-ink-900 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                        />
                      </div>
                    </div>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Address (optional, e.g. Hitech City)"
                      aria-label="Delivery address"
                      className="w-full rounded-xl border border-cream-300 bg-cream-50/40 px-3 py-2 text-xs text-ink-900 placeholder:text-ink-400 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                    />
                  </div>

                  <div className="rounded-xl bg-cream-50 px-3 py-2.5 ring-1 ring-cream-200/80">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">
                          Idempotency-Key
                        </p>
                        <p className="truncate font-mono text-[11px] text-ink-700">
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
                      className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{submitError}</span>
                    </div>
                  ) : null}

                  {!checkoutAuth.allowed ? (
                    <div
                      role="note"
                      className="space-y-3 rounded-2xl border border-saffron-200 bg-saffron-50/80 p-4 text-xs text-ink-800"
                    >
                      <div className="flex items-start gap-2">
                        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-saffron-700" />
                        <div>
                          <p className="font-bold text-ink-900">
                            {checkoutAuth.reason === 'LOGIN_REQUIRED'
                              ? 'Sign in required for checkout'
                              : 'Customer account required'}
                          </p>
                          <p className="mt-0.5 leading-relaxed text-ink-600">
                            {checkoutAuth.message}
                          </p>
                        </div>
                      </div>
                      {checkoutAuth.reason === 'LOGIN_REQUIRED' ? (
                        <div className="grid grid-cols-2 gap-2">
                          <Link
                            to={checkoutAuth.loginUrl}
                            className="inline-flex items-center justify-center rounded-xl bg-gradient-to-b from-tomato-500 to-tomato-600 px-3 py-2 text-xs font-semibold text-white shadow-warm transition hover:from-tomato-600 hover:to-tomato-700"
                          >
                            Log in
                          </Link>
                          <Link
                            to={checkoutAuth.registerUrl}
                            className="inline-flex items-center justify-center rounded-xl border border-cream-300 bg-white px-3 py-2 text-xs font-semibold text-ink-800 transition hover:bg-cream-100"
                          >
                            Sign up
                          </Link>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    loading={isSubmitting}
                    disabled={!checkoutAuth.allowed || cart.length === 0 || isSubmitting}
                  >
                    {isSubmitting
                      ? 'Placing Order…'
                      : !checkoutAuth.allowed
                        ? checkoutAuth.reason === 'LOGIN_REQUIRED'
                          ? 'Sign In to Place Order'
                          : 'Customer Role Required'
                        : `Place Order${itemCount > 0 ? ` • ${formatCurrency(estimatedSubtotal)}` : ''}`}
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
