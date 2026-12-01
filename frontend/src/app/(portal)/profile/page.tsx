'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import {
  changePasswordSchema,
  updateProfileSchema,
  type ChangePasswordFormValues,
  type UpdateProfileFormValues,
} from '@/src/schemas';
import { authService, getErrorMessage } from '@/src/services/api';
import {
  Button,
  ErrorState,
  FormField,
  Icon,
  LoadingTableSkeleton,
  RoleBadge,
  TextInput,
  UserAvatar,
  useToast,
} from '@/src/components/ui';
import { formatCurrency } from '@/src/lib/format';
import { formatDateTime } from '@/src/lib/dates';

export default function UserProfilePage() {
  const router = useRouter();
  const { user, status, error, refreshSession, setUser, logout } = useAuth();
  const { showToast } = useToast();

  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const profileForm = useForm<UpdateProfileFormValues>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      name: '',
      department: '',
      jobTitle: '',
      phone: '',
      notifications: {
        emailOnApproval: true,
        emailOnRejection: true,
        emailOnOverdueAlert: true,
        dailyDigest: false,
      },
    },
  });

  const passwordForm = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  useEffect(() => {
    if (!user) return;
    profileForm.reset({
      name: user.name,
      department: user.department,
      jobTitle: user.jobTitle ?? '',
      phone: user.phone ?? '',
      notifications: {
        emailOnApproval: user.notifications?.emailOnApproval ?? true,
        emailOnRejection: user.notifications?.emailOnRejection ?? true,
        emailOnOverdueAlert: user.notifications?.emailOnOverdueAlert ?? true,
        dailyDigest: user.notifications?.dailyDigest ?? false,
      },
    });
  }, [user, profileForm]);

  const onSubmitProfile = profileForm.handleSubmit(async (values) => {
    setProfileError(null);
    try {
      const response = await authService.updateProfile({
        name: values.name,
        department: values.department,
        jobTitle: values.jobTitle || undefined,
        phone: values.phone || undefined,
        notifications: values.notifications,
      });
      setUser(response.data);
      showToast({
        message: 'Profile and notification preferences updated.',
        tone: 'success',
      });
    } catch (err) {
      const msg = getErrorMessage(err);
      setProfileError(msg);
      showToast({ message: msg, tone: 'error' });
    }
  });

  const onSubmitPassword = passwordForm.handleSubmit(async (values) => {
    setPasswordError(null);
    try {
      await authService.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      passwordForm.reset();
      showToast({
        message: 'Password updated successfully.',
        tone: 'success',
      });
    } catch (err) {
      const msg = getErrorMessage(err);
      setPasswordError(msg);
      showToast({ message: msg, tone: 'error' });
    }
  });

  const handleSignOut = async () => {
    setSigningOut(true);
    await logout();
    router.replace('/login');
  };

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs">
          <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-lg w-fit">
            Account &amp; Role Settings
          </span>
          <h1 className="text-headline-lg text-on-surface">User Profile</h1>
        </div>
        {user && (
          <Button
            variant="danger"
            icon="logout"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
          >
            {signingOut ? 'Signing Out...' : 'Sign Out'}
          </Button>
        )}
      </div>

      {status === 'loading' ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <LoadingTableSkeleton rows={5} />
        </div>
      ) : !user ? (
        <div className="flex flex-col gap-space-md">
          <ErrorState
            title="Authenticated profile unavailable"
            message={
              error ??
              'Sign in through the Express backend to load your profile, role permissions, and approval limits.'
            }
            endpoint="GET /auth/me"
            onRetry={() => void refreshSession()}
          />
          <div className="flex justify-center">
            <Link
              href="/login"
              className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors"
            >
              <Icon name="login" className="text-lg" />
              Go to Sign In
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
          {/* Left Identity Summary Card (4 cols) */}
          <aside className="lg:col-span-4 bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-lg">
            <div className="flex items-center gap-space-md">
              <UserAvatar
                src={user.avatarUrl}
                name={user.name}
                initials={user.initials}
                size="md"
                className="w-14 h-14 text-title-lg"
              />
              <div className="min-w-0">
                <h2 className="text-headline-sm text-on-surface truncate">
                  {user.name}
                </h2>
                <p className="text-body-sm text-on-surface-variant truncate">
                  {user.email}
                </p>
                <div className="mt-1.5">
                  <RoleBadge role={user.role} />
                </div>
              </div>
            </div>

            <div className="bg-surface-container-low rounded-xl p-space-md flex flex-col gap-space-sm text-body-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Department</span>
                <span className="text-title-md text-on-surface">
                  {user.department}
                </span>
              </div>
              {user.costCenterCode && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Cost Center</span>
                  <span className="text-title-md text-on-surface font-mono">
                    {user.costCenterCode}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Account Status</span>
                <span className="text-label-md text-primary font-semibold">
                  {user.status ?? 'ACTIVE'}
                </span>
              </div>
              {user.lastLoginAt && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Last Sign-In</span>
                  <span className="text-label-md text-on-surface tabular-nums">
                    {formatDateTime(user.lastLoginAt)}
                  </span>
                </div>
              )}
            </div>

            {user.role === 'APPROVER' && (
              <div className="bg-primary-fixed/50 rounded-xl p-space-md flex flex-col gap-1">
                <span className="text-label-sm uppercase text-on-primary-fixed-variant">
                  Authorized Approval Limit
                </span>
                <span className="text-headline-md text-primary tabular-nums">
                  {user.approvalLimit !== undefined
                    ? formatCurrency(user.approvalLimit)
                    : 'Unlimited'}
                </span>
                <p className="text-body-sm text-on-primary-fixed-variant">
                  Requisitions above this threshold require escalation to a
                  higher approval tier.
                </p>
              </div>
            )}
          </aside>

          {/* Right Column: Forms (8 cols) */}
          <div className="lg:col-span-8 flex flex-col gap-space-lg">
            {/* Profile Details & Notification Preferences */}
            <section className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-md">
              <div>
                <h2 className="text-headline-sm text-on-surface">
                  Profile &amp; Notification Preferences
                </h2>
                <p className="text-body-sm text-on-surface-variant">
                  Update your contact details and procurement alert preferences.
                </p>
              </div>

              {profileError && (
                <div
                  role="alert"
                  className="p-space-sm rounded-xl bg-error-container text-on-error-container text-body-sm"
                >
                  {profileError}
                </div>
              )}

              <form
                onSubmit={onSubmitProfile}
                className="flex flex-col gap-space-md"
                noValidate
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
                  <FormField
                    label="Full Name"
                    htmlFor="profile-name"
                    required
                    error={profileForm.formState.errors.name?.message}
                  >
                    <TextInput
                      id="profile-name"
                      hasError={Boolean(profileForm.formState.errors.name)}
                      {...profileForm.register('name')}
                    />
                  </FormField>

                  <FormField
                    label="Department"
                    htmlFor="profile-dept"
                    required
                    error={profileForm.formState.errors.department?.message}
                  >
                    <TextInput
                      id="profile-dept"
                      hasError={Boolean(
                        profileForm.formState.errors.department
                      )}
                      {...profileForm.register('department')}
                    />
                  </FormField>

                  <FormField
                    label="Job Title"
                    htmlFor="profile-title"
                    error={profileForm.formState.errors.jobTitle?.message}
                  >
                    <TextInput
                      id="profile-title"
                      placeholder="e.g., Procurement Specialist"
                      {...profileForm.register('jobTitle')}
                    />
                  </FormField>

                  <FormField
                    label="Phone Number"
                    htmlFor="profile-phone"
                    error={profileForm.formState.errors.phone?.message}
                  >
                    <TextInput
                      id="profile-phone"
                      type="tel"
                      placeholder="+1 (555) 000-0000"
                      {...profileForm.register('phone')}
                    />
                  </FormField>
                </div>

                <div className="bg-surface-container-low rounded-xl p-space-md flex flex-col gap-space-sm">
                  <span className="text-label-md text-on-surface font-semibold">
                    Email Notifications
                  </span>
                  <label className="flex items-center gap-space-sm text-body-sm text-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded accent-primary-container"
                      {...profileForm.register('notifications.emailOnApproval')}
                    />
                    Notify me when requisitions are approved
                  </label>
                  <label className="flex items-center gap-space-sm text-body-sm text-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded accent-primary-container"
                      {...profileForm.register('notifications.emailOnRejection')}
                    />
                    Notify me when requisitions are rejected or changes are
                    requested
                  </label>
                  <label className="flex items-center gap-space-sm text-body-sm text-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded accent-primary-container"
                      {...profileForm.register(
                        'notifications.emailOnOverdueAlert'
                      )}
                    />
                    Alert me on overdue approval or delivery SLA breaches
                  </label>
                  <label className="flex items-center gap-space-sm text-body-sm text-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded accent-primary-container"
                      {...profileForm.register('notifications.dailyDigest')}
                    />
                    Send a daily procurement activity digest
                  </label>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary-container"
                    icon="save"
                    disabled={profileForm.formState.isSubmitting}
                  >
                    {profileForm.formState.isSubmitting
                      ? 'Saving...'
                      : 'Save Changes'}
                  </Button>
                </div>
              </form>
            </section>

            {/* Change Password Section */}
            <section className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-md">
              <div>
                <h2 className="text-headline-sm text-on-surface">
                  Security &amp; Password
                </h2>
                <p className="text-body-sm text-on-surface-variant">
                  Rotate your enterprise portal password regularly.
                </p>
              </div>

              {passwordError && (
                <div
                  role="alert"
                  className="p-space-sm rounded-xl bg-error-container text-on-error-container text-body-sm"
                >
                  {passwordError}
                </div>
              )}

              <form
                onSubmit={onSubmitPassword}
                className="grid grid-cols-1 md:grid-cols-3 gap-space-md"
                noValidate
              >
                <FormField
                  label="Current Password"
                  htmlFor="current-password"
                  required
                  error={passwordForm.formState.errors.currentPassword?.message}
                >
                  <TextInput
                    id="current-password"
                    type="password"
                    autoComplete="current-password"
                    hasError={Boolean(
                      passwordForm.formState.errors.currentPassword
                    )}
                    {...passwordForm.register('currentPassword')}
                  />
                </FormField>

                <FormField
                  label="New Password"
                  htmlFor="new-password"
                  required
                  error={passwordForm.formState.errors.newPassword?.message}
                >
                  <TextInput
                    id="new-password"
                    type="password"
                    autoComplete="new-password"
                    hasError={Boolean(
                      passwordForm.formState.errors.newPassword
                    )}
                    {...passwordForm.register('newPassword')}
                  />
                </FormField>

                <FormField
                  label="Confirm New Password"
                  htmlFor="confirm-password"
                  required
                  error={passwordForm.formState.errors.confirmPassword?.message}
                >
                  <TextInput
                    id="confirm-password"
                    type="password"
                    autoComplete="new-password"
                    hasError={Boolean(
                      passwordForm.formState.errors.confirmPassword
                    )}
                    {...passwordForm.register('confirmPassword')}
                  />
                </FormField>

                <div className="md:col-span-3 flex justify-end">
                  <Button
                    type="submit"
                    variant="secondary"
                    icon="lock_reset"
                    disabled={passwordForm.formState.isSubmitting}
                  >
                    {passwordForm.formState.isSubmitting
                      ? 'Updating...'
                      : 'Update Password'}
                  </Button>
                </div>
              </form>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
