'use client';

import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import {
  forgotPasswordSchema,
  loginSchema,
  type ForgotPasswordFormValues,
  type LoginFormValues,
} from '@/src/schemas';
import { authService, getErrorMessage } from '@/src/services/api';
import {
  Button,
  FormField,
  Icon,
  Modal,
  TextInput,
  useToast,
} from '@/src/components/ui';

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, backendConfigured, refreshSession } = useAuth();
  const { showToast } = useToast();

  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [ssoSubmitting, setSsoSubmitting] = useState(false);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
      rememberMe: false,
    },
  });

  const forgotForm = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmitLogin = handleSubmit(async (values) => {
    setAuthError(null);
    try {
      const authenticatedUser = await login(values);
      showToast({
        message: `Signed in as ${authenticatedUser.name} (${authenticatedUser.role}).`,
        tone: 'success',
      });
      const redirectParam = searchParams.get('redirect');
      if (redirectParam && redirectParam.startsWith('/')) {
        router.replace(redirectParam);
      } else {
        router.replace(
          authenticatedUser.role === 'APPROVER'
            ? '/dashboard/approver'
            : '/dashboard/requester'
        );
      }
    } catch (err) {
      setAuthError(
        getErrorMessage(
          err,
          'Unable to authenticate. Check your credentials or backend connection.'
        )
      );
    }
  });

  const handleEnterpriseSso = async () => {
    setAuthError(null);
    setSsoSubmitting(true);
    try {
      const email = getValues('email').trim() || undefined;
      const response = await authService.initiateSso(email);
      if (response.data.redirectUrl) {
        window.location.assign(response.data.redirectUrl);
      }
    } catch (err) {
      setAuthError(
        getErrorMessage(
          err,
          'Enterprise SSO could not be initiated because the backend API is unavailable.'
        )
      );
    } finally {
      setSsoSubmitting(false);
    }
  };

  const onSubmitForgotPassword = forgotForm.handleSubmit(async (values) => {
    setForgotError(null);
    setForgotSuccess(false);
    try {
      await authService.requestPasswordReset({ email: values.email });
      setForgotSuccess(true);
      showToast({
        message: `Password reset instructions sent to ${values.email}.`,
        tone: 'success',
      });
    } catch (err) {
      setForgotError(getErrorMessage(err));
    }
  });

  return (
    <main className="w-full min-h-screen bg-surface flex items-center justify-center p-space-lg">
      <div className="flex flex-col w-full">
        <div className="w-full max-w-[440px] mx-auto">
          <div className="bg-surface-container-lowest rounded-card shadow-md p-space-xl relative overflow-hidden">
            <div
              className="absolute -top-16 -right-16 w-40 h-40 rounded-full bg-primary/5 pointer-events-none"
              aria-hidden="true"
            />

            <div className="relative flex flex-col items-center text-center mb-space-lg">
              <span className="text-label-sm uppercase tracking-wider text-on-surface-variant mb-space-xs">
                Procurement Portal
              </span>
              <h1 className="text-headline-md text-on-surface">
                Sign in to Procurement Portal
              </h1>
              <p className="text-body-sm text-on-surface-variant mt-space-xs">
                Access purchase orders, vendor workflows, and spend analytics.
              </p>
            </div>

            {!backendConfigured && (
              <div
                role="status"
                className="mb-space-md p-space-md rounded-xl bg-tertiary-fixed/50 text-on-tertiary-fixed flex items-start gap-space-sm"
              >
                <Icon
                  name="cloud_off"
                  className="text-lg text-tertiary shrink-0 mt-0.5"
                />
                <div className="text-body-sm min-w-0">
                  <p className="font-semibold text-on-tertiary-fixed">
                    Backend API not configured
                  </p>
                  <p className="text-on-tertiary-fixed-variant mt-0.5">
                    Configure{' '}
                    <code className="font-mono">NEXT_PUBLIC_API_BASE_URL</code>{' '}
                    to connect authentication to your backend API.
                  </p>
                </div>
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="mb-space-md p-space-md rounded-xl bg-error-container text-on-error-container flex items-start justify-between gap-space-sm"
              >
                <div className="flex items-start gap-space-xs min-w-0">
                  <Icon
                    name="error_outline"
                    className="text-lg shrink-0 mt-0.5"
                  />
                  <p className="text-body-sm">{authError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshSession()}
                  className="text-label-md underline shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            <form
              className="flex flex-col gap-space-md"
              onSubmit={onSubmitLogin}
              noValidate
            >
              <FormField
                label="Work Email"
                htmlFor="login-email"
                error={errors.email?.message}
              >
                <TextInput
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  leadingIcon="mail"
                  placeholder="name@company.com"
                  hasError={Boolean(errors.email)}
                  {...register('email')}
                />
              </FormField>

              <FormField
                label="Password"
                htmlFor="login-password"
                error={errors.password?.message}
              >
                <TextInput
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  leadingIcon="lock"
                  placeholder="Enter your password"
                  hasError={Boolean(errors.password)}
                  trailingSlot={
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                      className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors flex items-center justify-center cursor-pointer"
                    >
                      <Icon
                        name={showPassword ? 'visibility_off' : 'visibility'}
                        className="text-[18px]"
                      />
                    </button>
                  }
                  {...register('password')}
                />
              </FormField>

              <div className="flex items-center justify-between pt-space-xs">
                <label className="inline-flex items-center gap-space-sm cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded bg-surface-container-low accent-primary-container cursor-pointer"
                    {...register('rememberMe')}
                  />
                  <span className="text-body-sm text-on-surface-variant">
                    Remember me
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForgotError(null);
                    setForgotSuccess(false);
                    forgotForm.reset({ email: getValues('email') });
                    setForgotOpen(true);
                  }}
                  className="text-label-lg text-primary-container hover:text-primary transition-colors cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-[40px] mt-space-xs rounded-xl bg-primary-container hover:bg-primary text-on-primary text-label-lg shadow-sm transition-all flex items-center justify-center gap-space-sm cursor-pointer disabled:opacity-60"
              >
                <span>{isSubmitting ? 'Signing in...' : 'Sign In'}</span>
                {!isSubmitting && (
                  <Icon name="arrow_forward" className="text-[18px]" />
                )}
              </button>

              <div className="flex items-center gap-space-md my-space-xs">
                <div className="flex-1 h-px bg-surface-container-high" />
                <span className="text-label-sm uppercase text-outline">Or</span>
                <div className="flex-1 h-px bg-surface-container-high" />
              </div>

              <button
                type="button"
                disabled={ssoSubmitting}
                onClick={() => void handleEnterpriseSso()}
                className="w-full h-[40px] rounded-xl bg-surface-container-low hover:bg-surface-container text-on-surface text-label-lg transition-colors flex items-center justify-center gap-space-sm cursor-pointer disabled:opacity-60"
              >
                <Icon
                  name="verified_user"
                  className="text-[18px] text-primary-container"
                />
                <span>
                  {ssoSubmitting
                    ? 'Connecting SSO...'
                    : 'Continue with Enterprise SSO'}
                </span>
              </button>
            </form>

            {!backendConfigured && (
              <div className="mt-space-lg pt-space-md border-t border-surface-container flex items-center justify-between gap-space-sm">
                <span className="text-body-sm text-on-surface-variant">
                  Inspecting frontend routes offline?
                </span>
                <Link
                  href="/dashboard/requester"
                  className="text-label-md text-primary hover:underline whitespace-nowrap"
                >
                  Open Portal Shell
                </Link>
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-space-md mt-space-md text-on-surface-variant text-body-sm">
            <span className="inline-flex items-center gap-1">
              <Icon
                name="shield"
                className="text-[16px] text-primary-container"
              />
              SOC 2 Type II
            </span>
            <span className="text-outline">•</span>
            <span>256-bit TLS</span>
            <span className="text-outline">•</span>
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="hover:text-on-surface transition-colors cursor-pointer"
            >
              IT Support
            </button>
          </div>
        </div>
      </div>

      {/* Forgot Password Modal */}
      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Reset Your Password"
        subtitle="Enter your corporate work email to request a password reset link."
        footer={
          <>
            <Button variant="subtle" onClick={() => setForgotOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary-container"
              disabled={forgotForm.formState.isSubmitting}
              onClick={() => void onSubmitForgotPassword()}
            >
              {forgotForm.formState.isSubmitting
                ? 'Sending...'
                : 'Send Reset Link'}
            </Button>
          </>
        }
      >
        <form onSubmit={onSubmitForgotPassword} className="flex flex-col gap-space-md">
          {forgotError && (
            <div
              role="alert"
              className="p-space-sm rounded-xl bg-error-container text-on-error-container text-body-sm"
            >
              {forgotError}
            </div>
          )}
          {forgotSuccess && (
            <div
              role="status"
              className="p-space-sm rounded-xl bg-primary-fixed text-on-primary-fixed text-body-sm"
            >
              Reset instructions have been requested from the backend service.
            </div>
          )}
          <FormField
            label="Work Email"
            htmlFor="forgot-email"
            required
            error={forgotForm.formState.errors.email?.message}
          >
            <TextInput
              id="forgot-email"
              type="email"
              leadingIcon="mail"
              placeholder="name@company.com"
              hasError={Boolean(forgotForm.formState.errors.email)}
              {...forgotForm.register('email')}
            />
          </FormField>
        </form>
      </Modal>

      {/* IT Support Modal */}
      <Modal
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        title="Enterprise IT & Procurement Support"
        subtitle="Need help with SSO access, role assignment, or approval limits?"
        footer={
          <Button variant="primary-container" onClick={() => setSupportOpen(false)}>
            Done
          </Button>
        }
      >
        <div className="flex flex-col gap-space-sm text-body-sm text-on-surface-variant">
          <p>
            Accounts are provisioned with either the <strong>REQUESTER</strong>{' '}
            or <strong>APPROVER</strong> role through your organization&apos;s
            identity provider and Express authentication API.
          </p>
          <p>
            If your approval threshold or department cost center needs updating,
            contact your Finance Systems Administrator after signing in.
          </p>
        </div>
      </Modal>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="w-full min-h-screen bg-surface flex items-center justify-center p-space-lg" />
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
