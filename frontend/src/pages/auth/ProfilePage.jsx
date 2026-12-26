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
        <h1 className="text-2xl font-bold text-slate-900">My Profile</h1>
        <p className="text-sm text-slate-500">Live account identity from GET /api/auth/me.</p>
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
        <CardBody>
          <dl className="grid gap-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Name</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">{user?.name || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Role</dt>
              <dd className="mt-1">
                <StatusBadge status={user?.role} />
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Email</dt>
              <dd className="mt-1 text-sm text-slate-800">{user?.email || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">User ID</dt>
              <dd className="mt-1 flex items-center gap-2">
                <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-800">
                  {user?.id || '—'}
                </code>
                <button
                  type="button"
                  onClick={copyId}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Copy User ID"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Created At</dt>
              <dd className="mt-1 text-sm text-slate-700">{formatDateTime(user?.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Updated At</dt>
              <dd className="mt-1 text-sm text-slate-700">{formatDateTime(user?.updatedAt)}</dd>
            </div>
          </dl>
        </CardBody>
      </Card>
    </div>
  );
}
