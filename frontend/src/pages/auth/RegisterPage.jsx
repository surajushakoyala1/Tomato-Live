import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Bike, ChefHat, ShoppingBag } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ROLES, ROLE_HOME_ROUTE } from '../../constants';
import { sanitizeNextPath } from '../../utils/publicBrowse';
import { cn, getErrorMessage } from '../../utils';
import { Logo } from '../../components/common/Logo';
import { Button } from '../../components/common/Button';
import { FoodImage } from '../../components/common/FoodImage';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  role: z.enum([ROLES.CUSTOMER, ROLES.RESTAURANT, ROLES.RIDER]),
});

const ROLE_OPTIONS = [
  { value: ROLES.CUSTOMER, label: 'Customer', desc: 'Order & track live', icon: ShoppingBag },
  { value: ROLES.RESTAURANT, label: 'Restaurant', desc: 'Manage kitchen', icon: ChefHat },
  { value: ROLES.RIDER, label: 'Rider', desc: 'Deliver & earn', icon: Bike },
];

export function RegisterPage() {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', role: ROLES.CUSTOMER },
  });

  const selectedRole = watch('role');

  const onSubmit = async (values) => {
    try {
      const user = await registerUser(values);
      toast.success('Account created successfully!');
      const nextPath = sanitizeNextPath(searchParams.get('next'), null);
      const allowNext =
        nextPath && (!nextPath.startsWith('/customer') || user.role === ROLES.CUSTOMER);
      navigate((allowNext ? nextPath : null) || ROLE_HOME_ROUTE[user.role] || '/profile', {
        replace: true,
      });
    } catch (error) {
      toast.error(getErrorMessage(error, 'Registration failed'));
    }
  };

  return (
    <div className="grid min-h-screen bg-cream-50 lg:grid-cols-12">
      <div className="relative hidden overflow-hidden lg:col-span-6 lg:flex lg:flex-col lg:justify-between">
        <FoodImage
          src="/images/rest-biryani.webp"
          alt="Aromatic Hyderabadi biryani served in a clay handi"
          priority
          className="absolute inset-0 h-full w-full"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900/90 via-ink-900/45 to-ink-900/55" />
        <div className="relative z-10 p-10">
          <Link to="/" className="inline-block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
            <Logo dark />
          </Link>
        </div>
        <div className="relative z-10 max-w-md space-y-4 p-10 text-white">
          <p className="font-display text-4xl font-extrabold leading-[1.12] tracking-tight">
            One platform for diners, kitchens &amp; riders.
          </p>
          <p className="text-sm leading-relaxed text-cream-100/90">
            Create an account in seconds. Riders automatically receive a durable capacity profile
            ready for live GPS sharing and dispatch offers.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10 lg:col-span-6">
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
            <h1 className="font-display text-2xl font-extrabold text-ink-900">
              Create your account
            </h1>
            <p className="mt-1.5 text-sm text-ink-500">
              Choose your role to get started with Tomato Live.
            </p>

            <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
              <div>
                <p className="mb-2 block text-xs font-semibold text-ink-700">I am joining as a</p>
                <div className="grid grid-cols-3 gap-2">
                  {ROLE_OPTIONS.map(({ value, label, desc, icon: Icon }) => {
                    const active = selectedRole === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setValue('role', value, { shouldValidate: true })}
                        className={cn(
                          'flex flex-col items-center gap-1 rounded-2xl border p-3 text-center transition-all',
                          active
                            ? 'border-tomato-500 bg-tomato-50 text-tomato-700 ring-1 ring-tomato-500'
                            : 'border-cream-200 bg-cream-50/50 text-ink-600 hover:border-cream-300 hover:bg-cream-100/60'
                        )}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        <span className="text-xs font-bold">{label}</span>
                        <span className="text-[10px] leading-tight text-ink-500">{desc}</span>
                      </button>
                    );
                  })}
                </div>
                <input type="hidden" {...register('role')} />
                {errors.role ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.role.message}</p>
                ) : null}
              </div>

              <div>
                <label htmlFor="name" className="block text-xs font-semibold text-ink-700">
                  Full name
                </label>
                <input
                  id="name"
                  type="text"
                  {...register('name')}
                  className="mt-1.5 w-full rounded-xl border border-cream-300 bg-cream-50/50 px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                  placeholder="Aarav Mehta"
                />
                {errors.name ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.name.message}</p>
                ) : null}
              </div>

              <div>
                <label htmlFor="email" className="block text-xs font-semibold text-ink-700">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  {...register('email')}
                  className="mt-1.5 w-full rounded-xl border border-cream-300 bg-cream-50/50 px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                  placeholder="aarav@example.com"
                />
                {errors.email ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>
                ) : null}
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold text-ink-700">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  {...register('password')}
                  className="mt-1.5 w-full rounded-xl border border-cream-300 bg-cream-50/50 px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
                  placeholder="Minimum 8 characters"
                />
                {errors.password ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
                ) : null}
              </div>

              <Button type="submit" loading={isSubmitting} className="mt-2 w-full" size="lg">
                Create Account <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <p className="mt-6 text-center text-sm text-ink-600">
              Already have an account?{' '}
              <Link
                to="/login"
                className="font-semibold text-tomato-600 transition hover:text-tomato-700 hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
