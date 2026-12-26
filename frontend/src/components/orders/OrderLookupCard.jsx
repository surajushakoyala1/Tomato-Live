import { useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '../common/Button';
import { Card, CardBody, CardHeader } from '../common/Card';

export function OrderLookupCard({
  title = 'Look Up Order by ID',
  subtitle = 'Fetch any authorized order directly from GET /api/orders/:id',
  onLookup,
  loading = false,
  placeholder = 'Enter 24-character MongoDB Order ID',
}) {
  const [orderId, setOrderId] = useState('');

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmed = orderId.trim();
    if (!trimmed) return;
    onLookup(trimmed);
  };

  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      <CardBody>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              type="text"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder={placeholder}
              aria-label="Order ID"
              className="w-full rounded-xl border border-cream-300 bg-cream-50/50 py-2.5 pl-10 pr-3.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
            />
          </div>
          <Button type="submit" loading={loading} disabled={!orderId.trim()}>
            Load Order
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
