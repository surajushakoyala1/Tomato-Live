import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Bot, MapPin, ShieldCheck, Zap } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ROLES, ROLE_HOME_ROUTE } from '../../constants';
import { sanitizeNextPath } from '../../utils/publicBrowse';
import { getErrorMessage } from '../../utils';
import { Logo } from '../../components/common/Logo';
import { Button } from '../../components/common/Button';
import { FoodImage } from '../../components/common/FoodImage';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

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
      const nextPath = sanitizeNextPath(searchParams.get('next'), null);
      const allowNext =
        nextPath && (!nextPath.startsWith('/customer') || user.role === ROLES.CUSTOMER);
      const target =
        location.state?.from?.pathname ||
        (allowNext ? nextPath : null) ||
        ROLE_HOME_ROUTE[user.role] ||
        '/profile';
      navigate(target, { replace: true });
    } catch (error) {
      toast.error(getErrorMessage(error, 'Invalid email or password'));
    }
  };

  return (
    <div className="grid min-h-screen bg-cream-50 lg:grid-cols-12">
      {/* Editorial photography panel */}
      <div className="relative hidden overflow-hidden lg:col-span-7 lg:flex lg:flex-col lg:justify-between">
        <FoodImage
          src="/images/hero-feast.webp"
          alt="Freshly prepared biryani, wood-fired pizza, dosa, and grain bowl spread on linen"
          priority
          className="absolute inset-0 h-full w-full"
          imgClassName="scale-[1.02]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900/90 via-ink-900/45 to-ink-900/35" />

        <div className="relative z-10 p-10">
          <Link to="/" className="inline-block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
            <Logo dark />
          </Link>
        </div>

        <div className="relative z-10 max-w-xl space-y-6 p-10 text-white">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1 text-xs font-semibold text-cream-50 backdrop-blur-md ring-1 ring-white/25">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-dot" />
            Live Dispatch Engine Online
          </span>
          <h1 className="font-display text-4xl font-extrabold leading-[1.1] tracking-tight xl:text-5xl">
            Fresh local kitchens, tracked to your door live.
          </h1>
          <p className="text-sm leading-relaxed text-cream-100/90">
            Order from neighborhood kitchens with verified server pricing, instant BullMQ rider
            dispatch, live SSE map updates, and grounded Gemini AI support.
          </p>

          <div className="grid grid-cols-2 gap-3 pt-2 text-xs font-medium text-cream-50">
            <div className="flex items-center gap-2.5 rounded-2xl bg-white/10 p-3.5 backdrop-blur-md ring-1 ring-white/15">
              <Zap className="h-4 w-4 shrink-0 text-saffron-200" />
              <span>Async BullMQ Dispatch</span>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl bg-white/10 p-3.5 backdrop-blur-md ring-1 ring-white/15">
              <MapPin className="h-4 w-4 shrink-0 text-tomato-300" />
              <span>Live SSE + Leaflet Map</span>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl bg-white/10 p-3.5 backdrop-blur-md ring-1 ring-white/15">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
              <span>JWT + RBAC + HMAC</span>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl bg-white/10 p-3.5 backdrop-blur-md ring-1 ring-white/15">
              <Bot className="h-4 w-4 shrink-0 text-sky-300" />
              <span>Grounded Gemini Support</span>
            </div>
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-10 lg:col-span-5">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center justify-between">
            <div className="lg:hidden">
              <Link to="/" className="inline-block">
                <Logo />
              </Link>
            </div>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-600 transition hover:text-ink-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to home
            </Link>
          </div>

          <div className="rounded-3xl border border-cream-200 bg-white p-8 shadow-elevated sm:p-10">
            <div>
              <h2 className="font-display text-2xl font-extrabold text-ink-900">Welcome back</h2>
              <p className="mt-1.5 text-sm text-ink-500">
                Sign in to your role-based Tomato Live workspace.
              </p>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="mt-7 space-y-4" noValidate>
              <div>
                <label htmlFor="email" className="block text-xs font-semibold text-ink-700">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  {...register('email')}
                  className="mt-1.5 w-full rounded-xl border border-cream-300 bg-cream-50/50 px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                  placeholder="you@example.com"
                />
                {errors.email ? (
                  <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.email.message}</p>
                ) : null}
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold text-ink-700">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  {...register('password')}
                  className="mt-1.5 w-full rounded-xl border border-cream-300 bg-cream-50/50 px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                  placeholder="••••••••"
                />
                {errors.password ? (
                  <p className="mt-1.5 text-xs font-medium text-rose-600">
                    {errors.password.message}
                  </p>
                ) : null}
              </div>

              <Button type="submit" loading={isSubmitting} className="mt-2 w-full" size="lg">
                Sign In <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <p className="mt-7 text-center text-sm text-ink-600">
              New to Tomato Live?{' '}
              <Link
                to="/register"
                className="font-semibold text-tomato-600 transition hover:text-tomato-700 hover:underline"
              >
                Create an account
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
