import { useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../hooks/useAuth';
import { formatDateTime, getErrorMessage } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button } from '../../components/common/Button';

export function ProfilePage() {
  const { user, refreshProfile } = useAuth();
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshProfile();
      toast.success('Profile synced with /api/auth/me');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setRefreshing(false);
    }
  };

  const copyId = async () => {
    if (!user?.id) return;
    await navigator.clipboard?.writeText(user.id);
    toast.success('User ID copied');
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-tomato-600">Account</p>
        <h1 className="mt-1 font-display text-3xl font-extrabold text-ink-900">My Profile</h1>
        <p className="mt-1 text-sm text-ink-500">Live account identity from GET /api/auth/me.</p>
      </div>

      <Card>
        <CardHeader
          title="Account Details"
          subtitle="Password hashes are never returned by the backend."
          action={
            <Button variant="secondary" size="sm" onClick={handleRefresh} loading={refreshing}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          }
        />
        <CardBody className="space-y-6">
          <div className="flex items-center gap-4 rounded-2xl bg-cream-50 p-4 ring-1 ring-cream-200/80">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-tomato-500 to-orange-500 font-display text-xl font-extrabold text-white shadow-warm">
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-bold text-ink-900">
                {user?.name || '—'}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <StatusBadge status={user?.role} />
                <span className="truncate text-xs text-ink-500">{user?.email || '—'}</span>
              </div>
            </div>
          </div>

          <dl className="grid gap-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-500">User ID</dt>
              <dd className="mt-1.5 flex items-center gap-2">
                <code className="rounded-lg bg-cream-100 px-2.5 py-1 font-mono text-xs text-ink-800">
                  {user?.id || '—'}
                </code>
                <button
                  type="button"
                  onClick={copyId}
                  className="rounded-lg p-1.5 text-ink-400 hover:bg-cream-100 hover:text-ink-700"
                  aria-label="Copy User ID"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-500">Email</dt>
              <dd className="mt-1.5 text-sm font-medium text-ink-800">{user?.email || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                Created At
              </dt>
              <dd className="mt-1.5 text-sm text-ink-700">{formatDateTime(user?.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                Updated At
              </dt>
              <dd className="mt-1.5 text-sm text-ink-700">{formatDateTime(user?.updatedAt)}</dd>
            </div>
          </dl>
        </CardBody>
      </Card>
    </div>
  );
}
