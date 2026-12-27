import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MapPin, Search, Store, UtensilsCrossed, Wrench } from 'lucide-react';
import { restaurantService } from '../../services/restaurantService';
import { getCuisineTag, getRestaurantImage } from '../../utils/foodImages';
import { cn, getErrorMessage } from '../../utils';
import { Card, CardBody } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { EmptyState } from '../../components/common/EmptyState';
import { SkeletonCard } from '../../components/common/Skeleton';
import { FoodImage } from '../../components/common/FoodImage';

export function RestaurantsPage({ basePath = '/customer/restaurants', publicMode = false } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSearch = (searchParams.get('search') || '').trim();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [searchQuery, setSearchQuery] = useState(initialSearch);

  useEffect(() => {
    const paramSearch = (searchParams.get('search') || '').trim();
    setSearchInput(paramSearch);
    setSearchQuery(paramSearch);
    setPage(1);
  }, [searchParams]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['restaurants', page, searchQuery],
    queryFn: ({ signal }) =>
      restaurantService.listRestaurants({ page, limit: 12, search: searchQuery, signal }),
    placeholderData: (prev) => prev,
  });

  const handleSearch = (e) => {
    e.preventDefault();
    const next = searchInput.trim();
    setPage(1);
    setSearchQuery(next);
    if (next) {
      setSearchParams({ search: next }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const clearSearch = () => {
    setSearchInput('');
    setSearchQuery('');
    setPage(1);
    setSearchParams({}, { replace: true });
  };

  const restaurants = data?.restaurants || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  return (
    <div
      className={cn(
        'space-y-6',
        publicMode && 'mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8'
      )}
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-tomato-600">
            Curated Kitchens
          </p>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-ink-900">
            Browse Restaurants
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Pick an active kitchen to explore its menu, build your cart, and track live delivery.
          </p>
        </div>

        {!publicMode ? (
          <Link to="/customer/orders/manual">
            <Button variant="secondary" size="sm">
              <Wrench className="h-3.5 w-3.5" /> Enter ID Manually
            </Button>
          </Link>
        ) : null}
      </div>

      <form
        onSubmit={handleSearch}
        className="flex flex-col gap-2 rounded-2xl border border-cream-200 bg-white p-2 shadow-card sm:flex-row"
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
            placeholder="Search by kitchen name (e.g. Biryani, Pizza, Dosa, Bowl)…"
            aria-label="Search restaurants"
            className="w-full rounded-xl border-0 bg-transparent py-2.5 pl-10 pr-4 text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
          />
        </div>
        <div className="flex gap-2">
          <Button type="submit" loading={isFetching}>
            Search
          </Button>
          {searchQuery ? (
            <Button variant="secondary" onClick={clearSearch}>
              Clear
            </Button>
          ) : null}
        </div>
      </form>

      {isLoading ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard withImage />
          <SkeletonCard withImage />
          <SkeletonCard withImage />
        </div>
      ) : isError ? (
        <Card>
          <CardBody className="space-y-3 py-12 text-center">
            <p className="text-sm font-semibold text-rose-700">
              {getErrorMessage(error, 'Failed to load restaurants')}
            </p>
            <Button variant="secondary" size="sm" onClick={() => refetch()}>
              Retry
            </Button>
          </CardBody>
        </Card>
      ) : restaurants.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Store}
              title={searchQuery ? 'No matching restaurants' : 'No active restaurants found'}
              description={
                searchQuery
                  ? `No restaurants matched "${searchQuery}". Try another keyword.`
                  : 'The database currently has no active restaurants. In development, run `npm run seed:restaurants` on the backend to add sample restaurants.'
              }
              action={
                searchQuery ? (
                  <Button variant="secondary" size="sm" onClick={clearSearch}>
                    Clear Search
                  </Button>
                ) : !publicMode ? (
                  <Link to="/customer/orders/manual">
                    <Button variant="secondary" size="sm">
                      Enter Restaurant ID Manually
                    </Button>
                  </Link>
                ) : null
              }
            />
          </CardBody>
        </Card>
      ) : (
        <>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((restaurant, idx) => (
              <Link
                key={restaurant.id}
                to={`${basePath}/${restaurant.id}`}
                className="group block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-tomato-500"
              >
                <Card className="h-full overflow-hidden transition-all duration-200 group-hover:-translate-y-1 group-hover:border-cream-300 group-hover:shadow-elevated">
                  <div className="relative">
                    <FoodImage
                      src={getRestaurantImage(restaurant.name, idx)}
                      alt={restaurant.name}
                      priority={idx < 2}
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
                      <h2 className="mt-1 font-display text-lg font-bold text-ink-900 transition group-hover:text-tomato-700">
                        {restaurant.name}
                      </h2>
                      {restaurant.location ? (
                        <p className="mt-2 inline-flex items-center gap-1 text-xs text-ink-500">
                          <MapPin className="h-3.5 w-3.5 text-ink-400" />
                          {restaurant.location.lat.toFixed(3)}, {restaurant.location.lng.toFixed(3)}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between border-t border-cream-100 pt-3.5 text-xs font-bold text-tomato-600">
                      <span>Browse Menu</span>
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                    </div>
                  </CardBody>
                </Card>
              </Link>
            ))}
          </div>

          {pagination.totalPages > 1 ? (
            <div className="flex items-center justify-between rounded-2xl border border-cream-200 bg-white px-5 py-3.5 text-xs text-ink-600 shadow-card">
              <span>
                Page <strong className="text-ink-900">{pagination.page}</strong> of{' '}
                <strong className="text-ink-900">{pagination.totalPages}</strong> ({pagination.total}{' '}
                restaurants)
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
