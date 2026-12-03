import type {
  ApiResponse,
  AuthSession,
  LoginCredentials,
  RegisterPayload,
  User,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const authService = {
  register(payload: RegisterPayload): Promise<ApiResponse<AuthSession>> {
    return apiClient.post<ApiResponse<AuthSession>>(API_ENDPOINTS.auth.register, payload);
  },

  login(credentials: LoginCredentials): Promise<ApiResponse<AuthSession>> {
    return apiClient.post<ApiResponse<AuthSession>>(API_ENDPOINTS.auth.login, credentials);
  },

  logout(): Promise<ApiResponse<{ loggedOut: boolean }>> {
    return apiClient.post<ApiResponse<{ loggedOut: boolean }>>(API_ENDPOINTS.auth.logout);
  },

  getCurrentUser(): Promise<ApiResponse<User>> {
    return apiClient.get<ApiResponse<User>>(API_ENDPOINTS.auth.me);
  },
};
