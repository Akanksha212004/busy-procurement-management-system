export type UserRole = 'REQUESTER' | 'APPROVER';

/** Account returned by login, registration, and GET /auth/me. */
export interface User {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: UserRole;
  /** Always present. Empty string when no department was set. */
  department: string;
  /** Present only for approvers. Exact dollar limit stored by the server. */
  approvalLimit?: number;
  createdAt: string;
}

export interface LoginCredentials {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  department?: string;
}

/** Login and registration set an HttpOnly session cookie. There is no access token. */
export interface AuthSession {
  user: User;
  expiresAt: string;
}
