import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MapPin, Search, Store, UtensilsCrossed, Wrench } from 'lucide-react';
import { restaurantService } from '../../services/restaurantService';
import { getErrorMessage } from '../../utils';
import { Card, CardBody } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { EmptyState } from '../../components/common/EmptyState';
import { SkeletonCard } from '../../components/common/Skeleton';

const CARD_GRADIENTS = [
  'from-tomato-500 via-orange-500 to-amber-500',
  'from-amber-500 via-orange-500 to-rose-500',
  'from-emerald-500 via-teal-500 to-cyan-600',
  'from-rose-500 via-pink-500 to-orange-500',
  'from-indigo-500 via-violet-500 to-fuchsia-500',
  'from-sky-500 via-blue-500 to-indigo-600',
];

export function RestaurantsPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['restaurants', page, searchQuery],
    queryFn: ({ signal }) =>
      restaurantService.listRestaurants({ page, limit: 12, search: searchQuery, signal }),
    placeholderData: (prev) => prev,
  });

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    setSearchQuery(searchInput.trim());
  };

  const clearSearch = () => {
    setSearchInput('');
    setSearchQuery('');
    setPage(1);
  };

  const restaurants = data?.restaurants || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Browse Restaurants</h1>
          <p className="text-sm text-slate-500">
            Select an active restaurant to browse its live menu and place an order.
          </p>
        </div>

        <Link to="/customer/orders/manual">
          <Button variant="secondary" size="sm">
            <Wrench className="h-3.5 w-3.5" /> Enter ID Manually
          </Button>
        </Link>
      </div>

      <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search restaurants by name (e.g. Biryani, Pizza, Dosa)…"
            aria-label="Search restaurants"
            className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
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
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : isError ? (
        <Card>
          <CardBody className="space-y-3 py-10 text-center">
            <p className="text-sm font-medium text-rose-700">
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
                ) : (
                  <Link to="/customer/orders/manual">
                    <Button variant="secondary" size="sm">
                      Enter Restaurant ID Manually
                    </Button>
                  </Link>
                )
              }
            />
          </CardBody>
        </Card>
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((restaurant, idx) => {
              const gradient = CARD_GRADIENTS[idx % CARD_GRADIENTS.length];
              return (
                <Link
                  key={restaurant.id}
                  to={`/customer/restaurants/${restaurant.id}`}
                  className="group block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-tomato-500"
                >
                  <Card className="h-full overflow-hidden transition duration-200 group-hover:-translate-y-0.5 group-hover:border-tomato-300 group-hover:shadow-md">
                    <div
                      className={`relative flex h-32 items-end justify-between bg-gradient-to-br ${gradient} p-4 text-white`}
                    >
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm">
                        <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shadow-sm">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Open
                      </span>
                    </div>

                    <CardBody className="flex flex-1 flex-col justify-between gap-4">
                      <div>
                        <h2 className="text-base font-bold text-slate-900 group-hover:text-tomato-700">
                          {restaurant.name}
                        </h2>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span>
                            <strong className="text-slate-700">
                              {restaurant.availableItemCount}
                            </strong>{' '}
                            items available
                          </span>
                          {restaurant.location ? (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {restaurant.location.lat.toFixed(3)},{' '}
                              {restaurant.location.lng.toFixed(3)}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-semibold text-tomato-600">
                        <span>Browse Menu</span>
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                      </div>
                    </CardBody>
                  </Card>
                </Link>
              );
            })}
          </div>

          {pagination.totalPages > 1 ? (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
              <span>
                Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong>{' '}
                ({pagination.total} restaurants)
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
