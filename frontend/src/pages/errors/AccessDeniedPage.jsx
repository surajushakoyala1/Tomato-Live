import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { ROLE_HOME_ROUTE } from '../../constants';
import { Button } from '../../components/common/Button';

export function AccessDeniedPage() {
  const { user } = useAuth();
  const home = ROLE_HOME_ROUTE[user?.role] || '/login';

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-rose-50 text-rose-600 ring-1 ring-rose-200">
        <ShieldAlert className="h-8 w-8" />
      </div>
      <h1 className="font-display text-3xl font-extrabold text-ink-900">Access Denied</h1>
      <p className="mt-2 max-w-md text-sm text-ink-600">
        Your account role (<strong>{user?.role || 'UNKNOWN'}</strong>) does not have permission to
        view this page.
      </p>
      <Link to={home} className="mt-6">
        <Button size="lg">Return to My Dashboard</Button>
      </Link>
    </div>
  );
}
