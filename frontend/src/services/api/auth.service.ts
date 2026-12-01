import type {
  ApiResponse,
  AuthSession,
  ChangePasswordPayload,
  ForgotPasswordPayload,
  LoginCredentials,
  UpdateProfilePayload,
  User,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const authService = {
  login(credentials: LoginCredentials): Promise<ApiResponse<AuthSession>> {
    return apiClient.post<ApiResponse<AuthSession>>(
      API_ENDPOINTS.auth.login,
      credentials
    );
  },

  initiateSso(email?: string): Promise<ApiResponse<{ redirectUrl: string }>> {
    return apiClient.post<ApiResponse<{ redirectUrl: string }>>(
      API_ENDPOINTS.auth.sso,
      { email }
    );
  },

  logout(): Promise<ApiResponse<{ loggedOut: boolean }>> {
    return apiClient.post<ApiResponse<{ loggedOut: boolean }>>(
      API_ENDPOINTS.auth.logout
    );
  },

  getCurrentUser(): Promise<ApiResponse<User>> {
    return apiClient.get<ApiResponse<User>>(API_ENDPOINTS.auth.me);
  },

  requestPasswordReset(
    payload: ForgotPasswordPayload
  ): Promise<ApiResponse<{ sent: boolean }>> {
    return apiClient.post<ApiResponse<{ sent: boolean }>>(
      API_ENDPOINTS.auth.forgotPassword,
      payload
    );
  },

  updateProfile(payload: UpdateProfilePayload): Promise<ApiResponse<User>> {
    return apiClient.patch<ApiResponse<User>>(
      API_ENDPOINTS.auth.profile,
      payload
    );
  },

  changePassword(
    payload: ChangePasswordPayload
  ): Promise<ApiResponse<{ updated: boolean }>> {
    return apiClient.post<ApiResponse<{ updated: boolean }>>(
      API_ENDPOINTS.auth.changePassword,
      payload
    );
  },
};
