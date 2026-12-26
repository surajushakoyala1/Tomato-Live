import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bot, MapPin, Package, PlusCircle } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { orderService } from '../../services/orderService';
import { Card, CardBody } from '../../components/common/Card';
import { Button } from '../../components/common/Button';

export function CustomerDashboardPage() {
  const { user } = useAuth();
  const { data: ordersSummary, isLoading: summaryLoading } = useQuery({
    queryKey: ['orders-history', 1, 'ALL'],
    queryFn: ({ signal }) => orderService.listOrders({ page: 1, limit: 10, signal }),
  });

  const totalOrders = ordersSummary?.pagination?.total ?? 0;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-gradient-to-br from-tomato-600 to-tomato-700 p-6 text-white shadow-card sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-tomato-100">
          Customer Workspace
        </p>
        <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
          Hello, {user?.name || 'Customer'}
        </h1>
        <p className="mt-2 max-w-xl text-sm text-tomato-100">
          Place idempotent orders, track your rider live over SSE with OpenStreetMap, or ask our
          grounded Gemini AI support assistant about any order.
        </p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Link to="/customer/restaurants">
            <Button variant="inverted">
              <PlusCircle className="h-4 w-4" /> Browse Restaurants
            </Button>
          </Link>
          <Link to="/tracking">
            <Button variant="ghost" className="border border-white/30 text-white hover:bg-white/10">
              <MapPin className="h-4 w-4" /> Live Tracking
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Link to="/customer/orders" className="block">
          <Card className="h-full transition hover:border-tomato-300">
            <CardBody className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">Total Orders</p>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {summaryLoading ? '—' : totalOrders}
                </p>
              </div>
              <div className="rounded-lg bg-tomato-50 p-2.5 text-tomato-600">
                <Package className="h-5 w-5" />
              </div>
            </CardBody>
          </Card>
        </Link>

        <Link to="/tracking" className="block">
          <Card className="h-full transition hover:border-tomato-300">
            <CardBody className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">Real-Time SSE Map</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">Track Active Delivery</p>
              </div>
              <div className="rounded-lg bg-blue-50 p-2.5 text-blue-600">
                <MapPin className="h-5 w-5" />
              </div>
            </CardBody>
          </Card>
        </Link>

        <Link to="/support" className="block">
          <Card className="h-full transition hover:border-tomato-300">
            <CardBody className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">Gemini Tool Calling</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">Ask AI Support</p>
              </div>
              <div className="rounded-lg bg-emerald-50 p-2.5 text-emerald-600">
                <Bot className="h-5 w-5" />
              </div>
            </CardBody>
          </Card>
        </Link>
      </div>
    </div>
  );
}
