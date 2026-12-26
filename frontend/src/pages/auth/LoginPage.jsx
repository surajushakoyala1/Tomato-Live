import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ShieldCheck, Zap, MapPin, Bot } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ROLE_HOME_ROUTE } from '../../constants';
import { getErrorMessage } from '../../utils';
import { Logo } from '../../components/common/Logo';
import { Button } from '../../components/common/Button';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values) => {
    try {
      const user = await login(values);
      toast.success(`Welcome back, ${user.name}!`);
      const target = location.state?.from?.pathname || ROLE_HOME_ROUTE[user.role] || '/profile';
      navigate(target, { replace: true });
    } catch (error) {
      toast.error(getErrorMessage(error, 'Invalid email or password'));
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-950 p-10 text-white lg:flex">
        <Logo dark />
        <div className="max-w-md space-y-6">
          <h1 className="text-3xl font-extrabold tracking-tight leading-tight">
            Real-time food delivery dispatch &amp; rider tracking.
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            Connected directly to your Tomato Live Express, MongoDB Atlas, Redis GEO, BullMQ, SSE,
            and Gemini AI backend.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2 text-xs text-slate-300">
            <div className="flex items-center gap-2 rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
              <Zap className="h-4 w-4 text-tomato-400" />
              <span>Async BullMQ Dispatch</span>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
              <MapPin className="h-4 w-4 text-tomato-400" />
              <span>Live SSE + Leaflet Map</span>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
              <ShieldCheck className="h-4 w-4 text-tomato-400" />
              <span>JWT + RBAC + HMAC</span>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
              <Bot className="h-4 w-4 text-tomato-400" />
              <span>Grounded Gemini Support</span>
            </div>
          </div>
        </div>
        <p className="text-xs text-slate-500">Tomato Live Operations Platform</p>
      </div>

      <div className="flex items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-card">
          <div className="mb-6 lg:hidden">
            <Logo />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Sign in to your account</h2>
          <p className="mt-1 text-sm text-slate-500">
            Access your role-based Tomato Live workspace.
          </p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="block text-xs font-semibold text-slate-700">
                Email address
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                {...register('email')}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                placeholder="you@example.com"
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
                autoComplete="current-password"
                {...register('password')}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-tomato-500 focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                placeholder="••••••••"
              />
              {errors.password ? (
                <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
              ) : null}
            </div>

            <Button type="submit" loading={isSubmitting} className="w-full" size="lg">
              Sign In
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-600">
            New to Tomato Live?{' '}
            <Link to="/register" className="font-semibold text-tomato-600 hover:text-tomato-700">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
