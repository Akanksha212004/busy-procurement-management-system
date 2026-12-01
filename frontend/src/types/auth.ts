/**
 * System roles strictly enforced across authentication, routing, and UI actions.
 */
export type UserRole = 'REQUESTER' | 'APPROVER';

export interface NotificationPreferences {
  emailOnApproval: boolean;
  emailOnRejection: boolean;
  emailOnOverdueAlert: boolean;
  dailyDigest: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: UserRole;
  department: string;
  costCenterCode?: string;
  jobTitle?: string;
  phone?: string;
  avatarUrl?: string;
  /** Maximum dollar amount an APPROVER is authorized to approve without escalation. */
  approvalLimit?: number;
  status?: 'ACTIVE' | 'INACTIVE';
  lastLoginAt?: string;
  createdAt?: string;
  notifications?: NotificationPreferences;
}

export interface LoginCredentials {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface AuthSession {
  user: User;
  accessToken: string;
  expiresAt: string;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface UpdateProfilePayload {
  name: string;
  department: string;
  jobTitle?: string;
  phone?: string;
  notifications: NotificationPreferences;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}
