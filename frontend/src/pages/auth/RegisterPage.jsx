import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../hooks/useAuth';
import { ROLES, ROLE_HOME_ROUTE } from '../../constants';
import { getErrorMessage } from '../../utils';
import { Logo } from '../../components/common/Logo';
import { Button } from '../../components/common/Button';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  role: z.enum([ROLES.CUSTOMER, ROLES.RESTAURANT, ROLES.RIDER]),
});

export function RegisterPage() {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', role: ROLES.CUSTOMER },
  });

  const onSubmit = async (values) => {
    try {
      const user = await registerUser(values);
      toast.success('Account created successfully!');
      navigate(ROLE_HOME_ROUTE[user.role] || '/profile', { replace: true });
    } catch (error) {
      toast.error(getErrorMessage(error, 'Registration failed'));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-card">
        <div className="mb-6">
          <Logo />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Create your account</h1>
        <p className="mt-1 text-sm text-slate-500">
          Public registration supports Customer, Restaurant, and Rider roles.
        </p>

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="name" className="block text-xs font-semibold text-slate-700">
              Full name
            </label>
            <input
              id="name"
              type="text"
              {...register('name')}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
              placeholder="Aarav Mehta"
            />
            {errors.name ? (
              <p className="mt-1 text-xs text-rose-600">{errors.name.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-slate-700">
              Email address
            </label>
            <input
              id="email"
              type="email"
              {...register('email')}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
              placeholder="aarav@example.com"
            />
            {errors.email ? (
              <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-slate-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              {...register('password')}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
              placeholder="Minimum 8 characters"
            />
            {errors.password ? (
              <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="role" className="block text-xs font-semibold text-slate-700">
              Account role
            </label>
            <select
              id="role"
              {...register('role')}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
            >
              <option value={ROLES.CUSTOMER}>Customer — place &amp; track orders</option>
              <option value={ROLES.RESTAURANT}>Restaurant — accept &amp; prepare orders</option>
              <option value={ROLES.RIDER}>Rider — accept offers &amp; share GPS</option>
            </select>
            {errors.role ? (
              <p className="mt-1 text-xs text-rose-600">{errors.role.message}</p>
            ) : null}
          </div>

          <Button type="submit" loading={isSubmitting} className="w-full" size="lg">
            Create Account
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-tomato-600 hover:text-tomato-700">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
