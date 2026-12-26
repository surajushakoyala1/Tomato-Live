import { Store, Bike, BarChart3 } from 'lucide-react';
import { BackendGapNotice } from '../../components/common/BackendGapNotice';
import { EmptyState } from '../../components/common/EmptyState';
import { Card, CardBody } from '../../components/common/Card';

export function AdminRestaurantsPage() {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
          Partners
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Restaurants
        </h1>
        <p className="mt-1 text-sm text-ink-500">Manage partner restaurants and trusted menus.</p>
      </div>
      <BackendGapNotice
        title="Restaurant management write endpoints are not yet exposed"
        endpoint="POST /api/restaurants"
        description="To avoid fabricating data, no placeholder admin management table is shown. Customers can browse active restaurants via GET /api/restaurants; once write endpoints are exposed, this page will manage them live."
      />
      <Card>
        <CardBody>
          <EmptyState
            icon={Store}
            title="Read-only restaurant catalog available"
            description="Existing backend validates restaurants internally during POST /api/orders and POST /api/orders/:id/status."
          />
        </CardBody>
      </Card>
    </div>
  );
}

export function AdminRidersPage() {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">Fleet</p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Riders
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Monitor rider online status, capacity, and assignments.
        </p>
      </div>
      <BackendGapNotice
        title="Rider fleet listing endpoint is not yet exposed"
        endpoint="GET /api/riders"
        description="Live rider GPS pings and online/offline states live in Redis (riders:locations, riders:status, riders:last_seen). Add a read-only admin endpoint to display the full fleet here."
      />
      <Card>
        <CardBody>
          <EmptyState
            icon={Bike}
            title="No fleet listing endpoint connected"
            description="Individual rider updates continue to work via POST /api/riders/:id/location and GET /api/riders/:id/offers."
          />
        </CardBody>
      </Card>
    </div>
  );
}

export function AdminAnalyticsPage() {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
          Insights
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Analytics
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Dispatch latency, offer acceptance, and delivery SLA metrics.
        </p>
      </div>
      <BackendGapNotice
        title="Analytics aggregation endpoint is not yet exposed"
        endpoint="GET /api/admin/metrics"
        description="Zero fake analytics are displayed. Run `npm run simulate:stress` locally for verified multi-worker load test metrics, or add a read-only metrics endpoint on the backend."
      />
      <Card>
        <CardBody>
          <EmptyState
            icon={BarChart3}
            title="Awaiting backend metrics API"
            description="Visit the Admin Dashboard for live API/MongoDB/Redis latency and order breakdowns."
          />
        </CardBody>
      </Card>
    </div>
  );
}
