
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

import type {
  LoginCredentials,
  RegisterPayload,
  User,
} from '@/src/types';

import {
  authService,
  getErrorMessage,
  isNetworkUnavailableError,
} from '@/src/services/api';

import { isBackendConfigured } from '@/src/services/api/config';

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
  register: (payload: RegisterPayload) => Promise<User>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  setUser: (user: User) => void;
  canApproveAmount: (amount: number) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const backendConfigured = isBackendConfigured();

  const [user, setUserState] = useState<User | null>(null);

  const [status, setStatus] = useState<AuthStatus>(
    backendConfigured ? 'loading' : 'backend_unavailable'
  );

  const [error, setError] = useState<string | null>(
    backendConfigured
      ? null
      : 'Server connection is not configured. Please check the API URL.'
  );

  const clearSession = useCallback(() => {
    setUserState(null);
    setStatus(
      isBackendConfigured() ? 'unauthenticated' : 'backend_unavailable'
    );
  }, []);

  const refreshSession = useCallback(async () => {
    if (!isBackendConfigured()) {
      setUserState(null);
      setStatus('backend_unavailable');
      setError('Cannot connect to the server. Please check the API URL.');
      return;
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
        setUserState(null);
        setStatus('unauthenticated');
        setError(null);
      }
    }
  }, []);

  useEffect(() => {
    // The backend manages authentication through an HttpOnly cookie.
    void refreshSession();

    return () => {
      // No token storage or manual token handling is required.
    };
  }, [refreshSession]);

  const login = useCallback(
    async (credentials: LoginCredentials): Promise<User> => {
      const response = await authService.login(credentials);
      const authenticatedUser = response.data.user;

      setUserState(authenticatedUser);
      setStatus('authenticated');
      setError(null);

      return authenticatedUser;
    },
    []
  );

  const register = useCallback(
    async (payload: RegisterPayload): Promise<User> => {
      const response = await authService.register(payload);
      const registeredUser = response.data.user;

      setUserState(registeredUser);
      setStatus('authenticated');
      setError(null);

      return registeredUser;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      if (isBackendConfigured()) {
        await authService.logout();
      }
    } catch {
      // Clear the local user state even if the server is unavailable.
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
      register,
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
      register,
      logout,
      refreshSession,
      setUser,
      canApproveAmount,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }

  return context;
}
