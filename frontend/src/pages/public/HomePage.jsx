import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bot,
  ChefHat,
  Clock,
  MapPin,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  UtensilsCrossed,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { restaurantService } from '../../services/restaurantService';
import { ROLE_HOME_ROUTE } from '../../constants';
import {
  buildRestaurantsListUrl,
  extractPopularDishesFromMenus,
  POPULAR_CATEGORIES,
  resolveRestaurantPath,
} from '../../utils/publicBrowse';
import { getCuisineTag, getMenuItemImage, getRestaurantImage } from '../../utils/foodImages';
import { formatCurrency, getErrorMessage } from '../../utils';
import { Card, CardBody } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { EmptyState } from '../../components/common/EmptyState';
import { SkeletonCard } from '../../components/common/Skeleton';
import { FoodImage } from '../../components/common/FoodImage';

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Discover & build your cart',
    description:
      'Browse active neighborhood kitchens and live menus without signing in. Sign in only when you are ready to place your order.',
    icon: ShoppingBag,
  },
  {
    step: '02',
    title: 'Kitchen preps & dispatches live',
    description:
      'Once paid via HMAC-verified webhook, kitchens accept your order and BullMQ asynchronously matches the nearest online rider.',
    icon: ChefHat,
  },
  {
    step: '03',
    title: 'Track every turn in real time',
    description:
      'Follow your rider on an interactive map over Server-Sent Events, view approximate ETA, and ask grounded AI support anytime.',
    icon: MapPin,
  },
];

const PLATFORM_FEATURES = [
  {
    title: 'Real-Time SSE Tracking',
    description:
      'Authenticated Server-Sent Events stream live rider coordinates, status changes, and ETA estimates directly onto OpenStreetMap.',
    icon: MapPin,
    accent: 'bg-tomato-50 text-tomato-600',
  },
  {
    title: 'Quick BullMQ Dispatch',
    description:
      'Redis GEO indexes live riders, detects silence after 60 seconds, and assigns nearest capacity-safe riders atomically with zero double booking.',
    icon: Zap,
    accent: 'bg-saffron-50 text-saffron-700',
  },
  {
    title: 'Secure Verified Checkout',
    description:
      'Backend-calculated totals, Idempotency-Key replay protection, JWT RBAC, and timing-safe HMAC-SHA256 payment webhook verification.',
    icon: ShieldCheck,
    accent: 'bg-emerald-50 text-emerald-700',
  },
];

export function HomePage() {
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');

  const dashboardRoute = ROLE_HOME_ROUTE[user?.role] || '/profile';

  const restaurantsQuery = useQuery({
    queryKey: ['public-home-restaurants'],
    queryFn: ({ signal }) => restaurantService.listRestaurants({ page: 1, limit: 6, signal }),
  });

  const restaurants = restaurantsQuery.data?.restaurants || [];
  const topRestaurantsForDishes = restaurants.slice(0, 3);

  const menuQueries = useQueries({
    queries: topRestaurantsForDishes.map((restaurant) => ({
      queryKey: ['public-home-menu', restaurant.id],
      queryFn: ({ signal }) =>
        restaurantService.getRestaurantMenu(restaurant.id, { availableOnly: true, signal }),
      staleTime: 60_000,
    })),
  });

  const popularDishes = extractPopularDishesFromMenus(
    menuQueries.map((q) => q.data).filter(Boolean),
    6
  );
  const dishesLoading =
    restaurantsQuery.isLoading ||
    (topRestaurantsForDishes.length > 0 && menuQueries.some((q) => q.isLoading));

  const handleHeroSearch = (e) => {
    e.preventDefault();
    navigate(buildRestaurantsListUrl(searchInput, '/restaurants'));
  };

  return (
    <div className="space-y-16 pb-4 sm:space-y-20">
      {/* Editorial Hero Section */}
      <section className="relative overflow-hidden bg-ink-900">
        <FoodImage
          src="/images/hero-feast.webp"
          alt="Freshly prepared biryani, wood-fired pizza, masala dosa, and grain bowls on warm linen"
          priority
          className="absolute inset-0 h-full w-full"
          imgClassName="scale-[1.02]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-ink-900/95 via-ink-900/80 to-ink-900/60 sm:via-ink-900/75 sm:to-ink-900/30"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-ink-900/75 via-ink-900/25 to-ink-900/40 sm:from-ink-900/50 sm:via-transparent sm:to-ink-900/20"
        />

        <div className="relative z-10 mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8 lg:py-28">
          <div className="max-w-2xl space-y-6 text-white">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-cream-50 backdrop-blur-md ring-1 ring-white/25">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-dot" />
              Fresh local kitchens • Real-time rider dispatch
            </span>

            <h1 className="font-display text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
              Craving something fresh? Track it{' '}
              <span className="text-tomato-300">live</span> to your door.
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-cream-100/90 sm:text-base">
              Explore neighborhood restaurants and menus freely, build your order with verified
              backend pricing, and watch live rider updates from kitchen to doorstep.
            </p>

            {/* Restaurant Search Bar */}
            <form
              onSubmit={handleHeroSearch}
              className="flex flex-col gap-2 rounded-2xl bg-white p-2 shadow-elevated sm:flex-row"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search restaurants (e.g. Biryani, Pizza, Dosa)…"
                  aria-label="Search restaurants"
                  className="w-full rounded-xl border-0 bg-transparent py-2.5 pl-10 pr-4 text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                />
              </div>
              <Button type="submit" size="lg" className="shrink-0">
                Find Food <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            {/* Primary CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {isAuthenticated ? (
                <Link
                  to={dashboardRoute}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-ink-900 shadow-card transition hover:bg-cream-50"
                >
                  Go to Dashboard <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <>
                  <Link
                    to="/register"
                    className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-ink-900 shadow-card transition hover:bg-cream-50"
                  >
                    Create Free Account <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    to="/login"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/35 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
                  >
                    Log in
                  </Link>
                </>
              )}
              <Link
                to="/restaurants"
                className="inline-flex items-center gap-1.5 px-2 py-2 text-sm font-semibold text-cream-100 transition hover:text-white"
              >
                Browse All Kitchens <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Popular Food Categories */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-tomato-600">
              Browse by craving
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold text-ink-900 sm:text-3xl">
              Popular Categories
            </h2>
          </div>
          <Link
            to="/restaurants"
            className="inline-flex items-center gap-1 text-sm font-semibold text-tomato-600 hover:text-tomato-700"
          >
            View all kitchens <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {POPULAR_CATEGORIES.map((category) => (
            <Link
              key={category.key}
              to={buildRestaurantsListUrl(category.query, '/restaurants')}
              className="group block rounded-2xl border border-cream-200 bg-white p-2.5 text-center shadow-card transition-all duration-200 hover:-translate-y-1 hover:border-tomato-200 hover:shadow-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-tomato-500"
            >
              <FoodImage
                src={category.image}
                alt={category.alt}
                className="aspect-[4/3] w-full rounded-xl"
                imgClassName="group-hover:scale-105"
              />
              <p className="mt-2.5 font-display text-sm font-bold text-ink-900 group-hover:text-tomato-700">
                {category.label}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* Featured Active Restaurants (REAL GET /api/restaurants) */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-tomato-600">
              Live Kitchen Catalog
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold text-ink-900 sm:text-3xl">
              Featured Restaurants
            </h2>
            <p className="mt-1 text-sm text-ink-500">
              Loaded directly from active kitchens on Tomato Live — no placeholder listings.
            </p>
          </div>
          <Link
            to="/restaurants"
            className="inline-flex items-center gap-1 text-sm font-semibold text-tomato-600 hover:text-tomato-700"
          >
            Explore all <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6">
          {restaurantsQuery.isLoading ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <SkeletonCard withImage />
              <SkeletonCard withImage />
              <SkeletonCard withImage />
            </div>
          ) : restaurantsQuery.isError ? (
            <Card>
              <CardBody className="space-y-3 py-10 text-center">
                <p className="text-sm font-semibold text-rose-700">
                  {getErrorMessage(restaurantsQuery.error, 'Unable to load restaurants right now.')}
                </p>
                <Button variant="secondary" size="sm" onClick={() => restaurantsQuery.refetch()}>
                  Retry
                </Button>
              </CardBody>
            </Card>
          ) : restaurants.length === 0 ? (
            <Card>
              <CardBody>
                <EmptyState
                  icon={Store}
                  title="No active restaurants available yet"
                  description="Check back soon — real restaurants appear here automatically once kitchens are seeded or activated in the backend."
                />
              </CardBody>
            </Card>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {restaurants.map((restaurant, idx) => (
                <Link
                  key={restaurant.id}
                  to={resolveRestaurantPath(restaurant.id, {
                    isAuthenticated,
                    role: user?.role,
                  })}
                  className="group block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-tomato-500"
                >
                  <Card className="h-full overflow-hidden transition-all duration-200 group-hover:-translate-y-1 group-hover:border-cream-300 group-hover:shadow-elevated">
                    <div className="relative">
                      <FoodImage
                        src={getRestaurantImage(restaurant.name, idx)}
                        alt={restaurant.name}
                        className="aspect-[16/10] w-full"
                        imgClassName="group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-ink-900/50 via-transparent to-transparent" />
                      <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-emerald-700 shadow-sm backdrop-blur-sm">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse-dot" />
                        Open Now
                      </span>
                      <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-ink-900/70 px-2.5 py-1 text-[11px] font-semibold text-cream-50 backdrop-blur-sm">
                        <UtensilsCrossed className="h-3 w-3 text-saffron-200" />
                        {restaurant.availableItemCount} available
                      </span>
                    </div>

                    <CardBody className="flex flex-1 flex-col justify-between gap-4 p-5">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-tomato-600">
                          {getCuisineTag(restaurant.name)}
                        </p>
                        <h3 className="mt-1 font-display text-lg font-bold text-ink-900 transition group-hover:text-tomato-700">
                          {restaurant.name}
                        </h3>
                      </div>

                      <div className="flex items-center justify-between border-t border-cream-100 pt-3.5 text-xs font-bold text-tomato-600">
                        <span>View Menu</span>
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                      </div>
                    </CardBody>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Popular Dishes (REAL GET /api/restaurants/:id/menu — shown only when live dishes exist) */}
      {dishesLoading || popularDishes.length > 0 ? (
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-tomato-600">
              From live menus
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold text-ink-900 sm:text-3xl">
              Popular Dishes
            </h2>
          </div>

          {dishesLoading ? (
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <SkeletonCard withImage />
              <SkeletonCard withImage />
              <SkeletonCard withImage />
            </div>
          ) : (
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {popularDishes.map((dish) => (
                <Link
                  key={`${dish.restaurantId}-${dish.itemId}`}
                  to={resolveRestaurantPath(dish.restaurantId, {
                    isAuthenticated,
                    role: user?.role,
                  })}
                  className="group flex overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-cream-300 hover:shadow-elevated"
                >
                  <FoodImage
                    src={getMenuItemImage(dish.name, dish.restaurantName)}
                    alt={dish.name}
                    className="h-28 w-28 shrink-0 sm:h-32 sm:w-32"
                    imgClassName="group-hover:scale-105"
                  />
                  <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
                    <div>
                      <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                        {dish.restaurantName}
                      </p>
                      <h3 className="mt-1 line-clamp-2 font-display text-sm font-bold text-ink-900 group-hover:text-tomato-700">
                        {dish.name}
                      </h3>
                    </div>
                    <div className="flex items-center justify-between pt-2">
                      <span className="font-display text-base font-extrabold text-tomato-600">
                        {formatCurrency(dish.price)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-ink-700 group-hover:text-tomato-700">
                        Order <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* How Tomato Live Works */}
      <section
        id="how-it-works"
        className="scroll-mt-20 border-y border-cream-200 bg-cream-100/60 py-16 sm:py-20"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-tomato-600">
              Simple &amp; Transparent
            </p>
            <h2 className="mt-1 font-display text-3xl font-extrabold text-ink-900">
              How Tomato Live Works
            </h2>
            <p className="mt-2 text-sm text-ink-600">
              Every order follows a verified state machine from cart to doorstep delivery.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {HOW_IT_WORKS_STEPS.map(({ step, title, description, icon: Icon }) => (
              <div
                key={step}
                className="relative rounded-3xl border border-cream-200 bg-white p-7 shadow-card"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-tomato-500 to-saffron-500 text-white shadow-warm">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <span className="font-display text-3xl font-extrabold text-cream-300">
                    {step}
                  </span>
                </div>
                <h3 className="mt-5 font-display text-lg font-bold text-ink-900">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-600">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Platform Features */}
      <section id="features" className="scroll-mt-20 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-xl">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-tomato-600">
              Engineered for reliability
            </p>
            <h2 className="mt-1 font-display text-3xl font-extrabold text-ink-900">
              Built for real-time speed &amp; safety
            </h2>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-cream-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700 shadow-card">
            <Bot className="h-4 w-4 text-tomato-600" />
            <span>Grounded Gemini AI Support included</span>
          </div>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {PLATFORM_FEATURES.map(({ title, description, icon: Icon, accent }) => (
            <Card key={title} className="h-full">
              <CardBody className="space-y-4 p-7">
                <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${accent}`}>
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="font-display text-lg font-bold text-ink-900">{title}</h3>
                <p className="text-sm leading-relaxed text-ink-600">{description}</p>
              </CardBody>
            </Card>
          ))}
        </div>
      </section>

      {/* Final Editorial CTA Banner */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-tomato-600 via-tomato-500 to-saffron-600 p-8 text-white shadow-elevated sm:p-12">
          <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-xl space-y-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-cream-50 ring-1 ring-white/25">
                <Clock className="h-3.5 w-3.5" /> Ready in minutes
              </span>
              <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
                {isAuthenticated
                  ? 'Welcome back to Tomato Live'
                  : 'Order smarter with live dispatch tracking'}
              </h2>
              <p className="text-sm leading-relaxed text-cream-50/90">
                {isAuthenticated
                  ? 'Head to your dashboard to manage orders, track deliveries live, or monitor kitchen dispatch.'
                  : 'Join as a Customer, Restaurant partner, or Delivery Rider in seconds.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              {isAuthenticated ? (
                <Link
                  to={dashboardRoute}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-tomato-700 shadow-card transition hover:bg-cream-50"
                >
                  Go to Dashboard <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <>
                  <Link
                    to="/register"
                    className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-tomato-700 shadow-card transition hover:bg-cream-50"
                  >
                    Get Started Free <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    to="/login"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/40 bg-white/10 px-6 py-3 text-sm font-bold text-white backdrop-blur-sm transition hover:bg-white/20"
                  >
                    Log in
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
