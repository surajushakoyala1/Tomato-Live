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
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder={placeholder}
              aria-label="Order ID"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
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
