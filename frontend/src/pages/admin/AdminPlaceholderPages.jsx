import { Store, Bike, BarChart3 } from 'lucide-react';
import { BackendGapNotice } from '../../components/common/BackendGapNotice';
import { EmptyState } from '../../components/common/EmptyState';
import { Card, CardBody } from '../../components/common/Card';

export function AdminRestaurantsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Restaurants</h1>
        <p className="text-sm text-slate-500">Manage partner restaurants and trusted menus.</p>
      </div>
      <BackendGapNotice
        title="Restaurant management endpoints are not yet exposed"
        endpoint="GET /api/restaurants, POST /api/restaurants"
        description="To avoid fabricating data, no placeholder restaurant list is shown. Once the backend exposes read/write restaurant endpoints, this page will render them live."
      />
      <Card>
        <CardBody>
          <EmptyState
            icon={Store}
            title="No restaurant listing endpoint connected"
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
        <h1 className="text-2xl font-bold text-slate-900">Riders</h1>
        <p className="text-sm text-slate-500">Monitor rider online status, capacity, and assignments.</p>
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
        <h1 className="text-2xl font-bold text-slate-900">Analytics</h1>
        <p className="text-sm text-slate-500">Dispatch latency, offer acceptance, and delivery SLA metrics.</p>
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
            description="Visit the Admin Dashboard for live API/MongoDB/Redis latency and session-order breakdowns."
          />
        </CardBody>
      </Card>
    </div>
  );
}
