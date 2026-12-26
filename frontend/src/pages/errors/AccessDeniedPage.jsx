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
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
        <ShieldAlert className="h-7 w-7" />
      </div>
      <h1 className="text-2xl font-bold text-slate-900">Access Denied</h1>
      <p className="mt-2 max-w-md text-sm text-slate-600">
        Your account role (<strong>{user?.role || 'UNKNOWN'}</strong>) does not have permission to
        view this page.
      </p>
      <Link to={home} className="mt-6">
        <Button>Return to My Dashboard</Button>
      </Link>
    </div>
  );
}
