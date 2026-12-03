'use client';

import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter, useSearchParams } from 'next/navigation';

import { useAuth } from '@/src/context/AuthContext';
import {
  loginSchema,
  registerSchema,
  type LoginFormValues,
  type RegisterFormValues,
} from '@/src/schemas/auth.schema';
import { authService, getErrorMessage } from '@/src/services/api';
import {
  FormField,
  Icon,
  TextInput,
  useToast,
} from '@/src/components/ui';

type PortalRole = 'REQUESTER' | 'APPROVER';

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, backendConfigured, refreshSession } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loginRoleFocus, setLoginRoleFocus] = useState<PortalRole>('REQUESTER');
  const [signupRole, setSignupRole] = useState<PortalRole>('REQUESTER');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', rememberMe: false },
  });

  const registerForm = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: '',
      email: '',
      department: '',
      password: '',
      confirmPassword: '',
    },
  });

  const goToDashboard = (role: string) => {
    const redirect = searchParams.get('redirect');
    if (redirect?.startsWith('/')) {
      router.replace(redirect);
      return;
    }
    router.replace(
      role === 'APPROVER'
        ? '/dashboard/approver'
        : '/dashboard/requester'
    );
  };

  const onLogin = loginForm.handleSubmit(async (values) => {
    setAuthError(null);
    try {
      const user = await login(values);
      showToast({ message: `Welcome, ${user.name}!`, tone: 'success' });
      goToDashboard(user.role);
    } catch (error) {
      setAuthError(getErrorMessage(error, 'Sign in failed.'));
    }
  });

  const onRegister = registerForm.handleSubmit(async (values) => {
    setAuthError(null);
    try {
      await authService.register({
        name: values.name,
        email: values.email,
        department: values.department,
        password: values.password,
        role: signupRole,
      } as RegisterFormValues & { role: PortalRole });

      await refreshSession();

      showToast({
        message:
          signupRole === 'APPROVER'
            ? 'Your approver account has been created.'
            : 'Your requester account has been created.',
        tone: 'success',
      });

      router.replace(
        signupRole === 'APPROVER'
          ? '/dashboard/approver'
          : '/dashboard/requester'
      );
    } catch (error) {
      setAuthError(getErrorMessage(error, 'Account creation failed.'));
    }
  });

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setAuthError(null);
  };

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-surface p-space-lg">
      <div className="w-full max-w-[440px]">
        <section className="relative overflow-hidden rounded-card bg-surface-container-lowest p-space-xl shadow-md">
          <div
            className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-primary/5"
            aria-hidden="true"
          />

          <header className="relative mb-space-lg flex flex-col items-center text-center">
            <span className="mb-space-xs text-label-sm uppercase tracking-wider text-on-surface-variant">
              Procurement Portal
            </span>
            <h1 className="text-headline-md text-on-surface">
              {mode === 'login' ? 'Welcome back' : 'Create your account'}
            </h1>
            <p className="mt-space-xs text-body-sm text-on-surface-variant">
              {mode === 'login'
                ? 'Sign in with your Requester or Approver credentials.'
                : 'Choose a role and create an account to get started.'}
            </p>
          </header>

          <div className="mb-space-lg grid grid-cols-2 rounded-xl bg-surface-container p-1">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`rounded-lg py-2 text-label-md ${
                mode === 'login'
                  ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                  : 'text-on-surface-variant'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`rounded-lg py-2 text-label-md ${
                mode === 'register'
                  ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                  : 'text-on-surface-variant'
              }`}
            >
              Sign up
            </button>
          </div>

          {!backendConfigured && (
            <div role="alert" className="mb-space-md rounded-xl bg-error-container p-space-md text-on-error-container text-body-sm">
              Backend is not configured. Set NEXT_PUBLIC_API_BASE_URL.
            </div>
          )}

          {authError && (
            <div role="alert" className="mb-space-md flex items-start justify-between gap-space-sm rounded-xl bg-error-container p-space-md text-on-error-container">
              <p className="text-body-sm">{authError}</p>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="text-label-md underline"
              >
                Close
              </button>
            </div>
          )}

          {mode === 'login' ? (
            <>
              <div className="mb-space-md">
                <span className="mb-space-xs block text-label-sm uppercase tracking-wider text-on-surface-variant">
                  Signing in as
                </span>
                <div className="grid grid-cols-2 gap-space-xs rounded-xl bg-surface-container p-1">
                  <button
                    type="button"
                    onClick={() => setLoginRoleFocus('REQUESTER')}
                    className={`rounded-lg py-1.5 text-label-md ${
                      loginRoleFocus === 'REQUESTER'
                        ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    Requester
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoginRoleFocus('APPROVER')}
                    className={`rounded-lg py-1.5 text-label-md ${
                      loginRoleFocus === 'APPROVER'
                        ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    Approver
                  </button>
                </div>
              </div>

              <form className="flex flex-col gap-space-md" onSubmit={onLogin} noValidate>
                <FormField label="Email address" htmlFor="login-email" error={loginForm.formState.errors.email?.message}>
                  <TextInput
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    leadingIcon="mail"
                    placeholder={
                      loginRoleFocus === 'APPROVER'
                        ? 'Enter approver email'
                        : 'Enter requester email'
                    }
                    hasError={Boolean(loginForm.formState.errors.email)}
                    {...loginForm.register('email')}
                  />
                </FormField>

                <FormField label="Password" htmlFor="login-password" error={loginForm.formState.errors.password?.message}>
                  <TextInput
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    leadingIcon="lock"
                    placeholder="Enter your password"
                    hasError={Boolean(loginForm.formState.errors.password)}
                    trailingSlot={
                      <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label="Toggle password visibility">
                        <Icon name={showPassword ? 'visibility_off' : 'visibility'} />
                      </button>
                    }
                    {...loginForm.register('password')}
                  />
                </FormField>

                <label className="flex cursor-pointer items-center gap-space-sm">
                  <input type="checkbox" className="h-4 w-4 accent-primary-container" {...loginForm.register('rememberMe')} />
                  <span className="text-body-sm text-on-surface-variant">Remember me</span>
                </label>

                <button
                  type="submit"
                  disabled={loginForm.formState.isSubmitting || !backendConfigured}
                  className="mt-space-xs flex h-[44px] w-full items-center justify-center gap-space-sm rounded-xl bg-primary-container text-label-lg text-on-primary shadow-sm disabled:opacity-60"
                >
                  {loginForm.formState.isSubmitting
                    ? 'Signing in...'
                    : `Sign in as ${loginRoleFocus === 'APPROVER' ? 'Approver' : 'Requester'}`}
                  <Icon name="arrow_forward" />
                </button>
              </form>
            </>
          ) : (
            <form className="flex flex-col gap-space-md" onSubmit={onRegister} noValidate>
              <div>
                <span className="mb-space-xs block text-label-sm uppercase tracking-wider text-on-surface-variant">
                  Account role
                </span>
                <div className="grid grid-cols-2 gap-space-xs rounded-xl bg-surface-container p-1">
                  <button
                    type="button"
                    onClick={() => setSignupRole('REQUESTER')}
                    className={`rounded-lg py-1.5 text-label-md ${
                      signupRole === 'REQUESTER'
                        ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    Requester
                  </button>
                  <button
                    type="button"
                    onClick={() => setSignupRole('APPROVER')}
                    className={`rounded-lg py-1.5 text-label-md ${
                      signupRole === 'APPROVER'
                        ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    Approver
                  </button>
                </div>
              </div>

              <FormField label="Full name" htmlFor="register-name" error={registerForm.formState.errors.name?.message}>
                <TextInput
                  id="register-name"
                  placeholder="Enter your full name"
                  autoComplete="name"
                  hasError={Boolean(registerForm.formState.errors.name)}
                  {...registerForm.register('name')}
                />
              </FormField>

              <FormField label="Email address" htmlFor="register-email" error={registerForm.formState.errors.email?.message}>
                <TextInput
                  id="register-email"
                  type="email"
                  placeholder="Enter your email"
                  autoComplete="email"
                  leadingIcon="mail"
                  hasError={Boolean(registerForm.formState.errors.email)}
                  {...registerForm.register('email')}
                />
              </FormField>

              <FormField label="Department" htmlFor="register-department" error={registerForm.formState.errors.department?.message}>
                <TextInput
                  id="register-department"
                  placeholder="e.g. Engineering"
                  hasError={Boolean(registerForm.formState.errors.department)}
                  {...registerForm.register('department')}
                />
              </FormField>

              <FormField label="Password" htmlFor="register-password" error={registerForm.formState.errors.password?.message}>
                <TextInput
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                  hasError={Boolean(registerForm.formState.errors.password)}
                  {...registerForm.register('password')}
                />
              </FormField>

              <FormField label="Confirm password" htmlFor="confirm-password" error={registerForm.formState.errors.confirmPassword?.message}>
                <TextInput
                  id="confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Re-enter your password"
                  autoComplete="new-password"
                  hasError={Boolean(registerForm.formState.errors.confirmPassword)}
                  {...registerForm.register('confirmPassword')}
                />
              </FormField>

              <button
                type="submit"
                disabled={registerForm.formState.isSubmitting || !backendConfigured}
                className="mt-space-xs flex h-[44px] w-full items-center justify-center gap-space-sm rounded-xl bg-primary-container text-label-lg text-on-primary shadow-sm disabled:opacity-60"
              >
                {registerForm.formState.isSubmitting
                  ? 'Creating account...'
                  : `Create ${signupRole === 'APPROVER' ? 'Approver' : 'Requester'} account`}
                <Icon name="arrow_forward" />
              </button>
            </form>
          )}
        </section>

        <p className="mt-space-md text-center text-body-sm text-on-surface-variant">
          Purchase Requisition Management
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-surface p-space-lg">
          <p className="text-body-sm text-on-surface-variant">Loading...</p>
        </main>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}