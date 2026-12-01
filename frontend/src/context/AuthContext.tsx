'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { LoginCredentials, User } from '@/src/types';
import {
  apiClient,
  authService,
  getErrorMessage,
  isBackendConfigured,
  isNetworkUnavailableError,
} from '@/src/services/api';

const TOKEN_STORAGE_KEY = 'procurement_portal_access_token';

export type AuthStatus =
  | 'loading'
  | 'authenticated'
  | 'unauthenticated'
  | 'backend_unavailable';

interface AuthContextValue {
  user: User | null;
  status: AuthStatus;
  error: string | null;
  backendConfigured: boolean;
  isAuthenticated: boolean;
  isRequester: boolean;
  isApprover: boolean;
  login: (credentials: LoginCredentials) => Promise<User>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  setUser: (user: User) => void;
  canApproveAmount: (amount: number) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return (
      window.localStorage.getItem(TOKEN_STORAGE_KEY) ??
      window.sessionStorage.getItem(TOKEN_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

function persistToken(token: string | null, rememberMe: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    if (token) {
      if (rememberMe) {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
      } else {
        window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
      }
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const backendConfigured = isBackendConfigured();
  const [user, setUserState] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>(
    backendConfigured ? 'loading' : 'backend_unavailable'
  );
  const [error, setError] = useState<string | null>(
    backendConfigured
      ? null
      : 'Backend API base URL is not configured. Set NEXT_PUBLIC_API_BASE_URL in your environment to enable authentication and live data.'
  );

  const clearSession = useCallback(() => {
    persistToken(null, false);
    apiClient.setAuthToken(null);
    setUserState(null);
    setStatus(isBackendConfigured() ? 'unauthenticated' : 'backend_unavailable');
  }, []);

  const refreshSession = useCallback(async () => {
    if (!isBackendConfigured()) {
      setUserState(null);
      setStatus('backend_unavailable');
      setError(
        'Backend API base URL is not configured. Set NEXT_PUBLIC_API_BASE_URL to connect to the backend API.'
      );
      return;
    }

    const storedToken = readStoredToken();
    if (storedToken) {
      apiClient.setAuthToken(storedToken);
    }

    setStatus('loading');
    setError(null);

    try {
      const response = await authService.getCurrentUser();
      setUserState(response.data);
      setStatus('authenticated');
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        setUserState(null);
        setStatus('backend_unavailable');
        setError(getErrorMessage(err));
      } else {
        persistToken(null, false);
        apiClient.setAuthToken(null);
        setUserState(null);
        setStatus('unauthenticated');
        setError(null);
      }
    }
  }, []);

  useEffect(() => {
    apiClient.onUnauthorized(() => {
      clearSession();
    });
    void refreshSession();
    return () => {
      apiClient.onUnauthorized(null);
    };
  }, [clearSession, refreshSession]);

  const login = useCallback(async (credentials: LoginCredentials): Promise<User> => {
    const response = await authService.login(credentials);
    const { accessToken, user: authenticatedUser } = response.data;
    apiClient.setAuthToken(accessToken);
    persistToken(accessToken, credentials.rememberMe);
    setUserState(authenticatedUser);
    setStatus('authenticated');
    setError(null);
    return authenticatedUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (isBackendConfigured()) {
        await authService.logout();
      }
    } catch {
      // Proceed to clear local session even if server logout fails
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const setUser = useCallback((nextUser: User) => {
    setUserState(nextUser);
  }, []);

  const canApproveAmount = useCallback(
    (amount: number): boolean => {
      if (!user || user.role !== 'APPROVER') return false;
      if (user.approvalLimit === undefined || user.approvalLimit === null) {
        return true;
      }
      return amount <= user.approvalLimit;
    },
    [user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      error,
      backendConfigured,
      isAuthenticated: status === 'authenticated' && user !== null,
      isRequester: user?.role === 'REQUESTER',
      isApprover: user?.role === 'APPROVER',
      login,
      logout,
      refreshSession,
      setUser,
      canApproveAmount,
    }),
    [
      user,
      status,
      error,
      backendConfigured,
      login,
      logout,
      refreshSession,
      setUser,
      canApproveAmount,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
