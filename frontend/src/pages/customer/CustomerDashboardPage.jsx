import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bot, MapPin, Package, Search, Store, UtensilsCrossed } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { orderService } from '../../services/orderService';
import { restaurantService } from '../../services/restaurantService';
import { getCuisineTag, getRestaurantImage } from '../../utils/foodImages';
import { Card, CardBody } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { FoodImage } from '../../components/common/FoodImage';
import { SkeletonCard } from '../../components/common/Skeleton';

export function CustomerDashboardPage() {
  const { user } = useAuth();

  const { data: ordersSummary, isLoading: summaryLoading } = useQuery({
    queryKey: ['orders-history', 1, 'ALL'],
    queryFn: ({ signal }) => orderService.listOrders({ page: 1, limit: 10, signal }),
  });

  const { data: restaurantsData, isLoading: restaurantsLoading } = useQuery({
    queryKey: ['restaurants', 1, ''],
    queryFn: ({ signal }) => restaurantService.listRestaurants({ page: 1, limit: 6, signal }),
  });

  const totalOrders = ordersSummary?.pagination?.total ?? 0;
  const featuredRestaurants = restaurantsData?.restaurants || [];

  return (
    <div className="space-y-8">
      {/* Editorial Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl shadow-elevated">
        <FoodImage
          src="/images/hero-feast.webp"
          alt="Warm editorial spread of biryani, wood-fired pizza, masala dosa, and grain bowl"
          priority
          className="absolute inset-0 h-full w-full"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-ink-900/90 via-ink-900/65 to-ink-900/20" />

        <div className="relative z-10 flex flex-col justify-between gap-6 p-7 sm:p-10 lg:p-12">
          <div className="max-w-xl space-y-3 text-white">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-cream-50 backdrop-blur-md ring-1 ring-white/25">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-dot" />
              Fresh from local kitchens
            </span>
            <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
              Craving something warm, {user?.name?.split(' ')[0] || 'friend'}?
            </h1>
            <p className="max-w-lg text-sm leading-relaxed text-cream-100/90">
              Browse active neighborhood kitchens, place idempotent orders with backend-verified
              pricing, and watch your rider arrive live over SSE.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link to="/customer/restaurants">
              <Button size="lg">
                <Search className="h-4 w-4" /> Explore Restaurants
              </Button>
            </Link>
            <Link to="/tracking">
              <Button
                variant="ghost"
                size="lg"
                className="border border-white/30 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20 hover:text-white"
              >
                <MapPin className="h-4 w-4" /> Track Active Order
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Quick Action Cards */}
      <section className="grid gap-4 sm:grid-cols-3">
        <Link to="/customer/orders" className="group block">
          <Card className="h-full transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-tomato-300 group-hover:shadow-elevated">
            <CardBody className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                  Total Orders
                </p>
                <p className="mt-1.5 font-display text-3xl font-extrabold text-ink-900">
                  {summaryLoading ? '—' : totalOrders}
                </p>
                <p className="mt-1 text-xs font-medium text-tomato-600">View order history →</p>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-tomato-50 text-tomato-600 ring-1 ring-tomato-100">
                <Package className="h-5 w-5" />
              </div>
            </CardBody>
          </Card>
        </Link>

        <Link to="/tracking" className="group block">
          <Card className="h-full transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-tomato-300 group-hover:shadow-elevated">
            <CardBody className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                  Real-Time Map
                </p>
                <p className="mt-1.5 font-display text-lg font-bold text-ink-900">
                  Live SSE Tracking
                </p>
                <p className="mt-1 text-xs font-medium text-tomato-600">Open live map →</p>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-saffron-50 text-saffron-600 ring-1 ring-saffron-200/70">
                <MapPin className="h-5 w-5" />
              </div>
            </CardBody>
          </Card>
        </Link>

        <Link to="/support" className="group block">
          <Card className="h-full transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-tomato-300 group-hover:shadow-elevated">
            <CardBody className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                  Gemini Tool Calling
                </p>
                <p className="mt-1.5 font-display text-lg font-bold text-ink-900">
                  Ask AI Support
                </p>
                <p className="mt-1 text-xs font-medium text-tomato-600">Start chat →</p>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70">
                <Bot className="h-5 w-5" />
              </div>
            </CardBody>
          </Card>
        </Link>
      </section>

      {/* Featured Active Restaurants (Real GET /api/restaurants) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-extrabold text-ink-900 sm:text-2xl">
              Active Kitchens Near You
            </h2>
            <p className="mt-0.5 text-sm text-ink-500">
              Live restaurants loaded directly from your Tomato Live catalog.
            </p>
          </div>
          <Link
            to="/customer/restaurants"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-tomato-600 transition hover:text-tomato-700"
          >
            View all kitchens <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {restaurantsLoading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <SkeletonCard withImage />
            <SkeletonCard withImage />
            <SkeletonCard withImage />
          </div>
        ) : featuredRestaurants.length === 0 ? (
          <Card>
            <CardBody className="flex flex-col items-center py-10 text-center">
              <Store className="h-8 w-8 text-ink-400" />
              <p className="mt-3 text-sm font-semibold text-ink-800">No active restaurants yet</p>
              <p className="mt-1 text-xs text-ink-500">
                Browse the restaurant directory or enter an ID manually.
              </p>
              <Link to="/customer/restaurants" className="mt-4">
                <Button size="sm" variant="secondary">
                  Open Restaurants
                </Button>
              </Link>
            </CardBody>
          </Card>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {featuredRestaurants.slice(0, 6).map((restaurant, idx) => (
              <Link
                key={restaurant.id}
                to={`/customer/restaurants/${restaurant.id}`}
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
                    <div className="absolute inset-0 bg-gradient-to-t from-ink-900/45 via-transparent to-transparent" />
                    <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-emerald-700 shadow-sm backdrop-blur-sm">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse-dot" />
                      Open
                    </span>
                    <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-ink-900/70 px-2.5 py-1 text-[11px] font-semibold text-cream-50 backdrop-blur-sm">
                      <UtensilsCrossed className="h-3 w-3 text-saffron-200" />
                      {restaurant.availableItemCount} dishes
                    </span>
                  </div>

                  <CardBody className="p-5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-tomato-600">
                      {getCuisineTag(restaurant.name)}
                    </p>
                    <h3 className="mt-1 font-display text-base font-bold text-ink-900 transition group-hover:text-tomato-700">
                      {restaurant.name}
                    </h3>
                    <div className="mt-3 flex items-center justify-between border-t border-cream-100 pt-3 text-xs font-semibold text-ink-600">
                      <span>Explore menu</span>
                      <ArrowRight className="h-4 w-4 text-tomato-600 transition-transform group-hover:translate-x-1" />
                    </div>
                  </CardBody>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
