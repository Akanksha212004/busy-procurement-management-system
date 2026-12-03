import type { ApiErrorPayload, ApiRequestConfig } from '@/src/types';
import { API_BASE_URL, API_TIMEOUT_MS, isBackendConfigured } from './config';

const DEFAULT_TIMEOUT_MS = API_TIMEOUT_MS;

export class ApiError extends Error {
  public readonly code: string;
  public readonly status?: number;
  public readonly details?: Record<string, string[]>;

  constructor(payload: ApiErrorPayload) {
    super(payload.message);
    this.name = 'ApiError';
    this.code = payload.code;
    this.status = payload.status;
    this.details = payload.details;
  }
}

export class BackendNotConnectedError extends ApiError {
  public readonly endpoint: string;
  public readonly method: string;

  constructor(method: string, endpoint: string) {
    super({
      code: 'BACKEND_NOT_CONNECTED',
      message: `The server address is not configured. Set NEXT_PUBLIC_API_BASE_URL before using ${method} ${endpoint}.`,
    });
    this.name = 'BackendNotConnectedError';
    this.method = method;
    this.endpoint = endpoint;
  }
}

export function isBackendNotConnectedError(
  error: unknown
): error is BackendNotConnectedError {
  return error instanceof BackendNotConnectedError;
}

export function isNetworkUnavailableError(error: unknown): boolean {
  if (error instanceof BackendNotConnectedError) return true;
  if (error instanceof ApiError) {
    return (
      error.code === 'NETWORK_ERROR' ||
      error.code === 'REQUEST_TIMEOUT' ||
      error.code === 'BACKEND_NOT_CONNECTED'
    );
  }
  return false;
}

export function getErrorMessage(
  error: unknown,
  fallback = 'Something went wrong while contacting the server.'
): string {
  if (error instanceof ApiError) {
    const details = error.details
      ? Object.values(error.details)
          .flat()
          .filter((message) => typeof message === 'string' && message.trim())
      : [];
    if (details.length > 0) {
      return details.join(' ');
    }
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

class HttpApiClient {
  private unauthorizedHandler: (() => void) | null = null;

  public onUnauthorized(handler: (() => void) | null): void {
    this.unauthorizedHandler = handler;
  }

  public isConfigured(): boolean {
    return isBackendConfigured();
  }

  private buildUrl(
    endpoint: string,
    params?: ApiRequestConfig['params']
  ): string {
    const base = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    if (!params) return base;

    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, String(value));
      }
    }
    const qs = searchParams.toString();
    return qs ? `${base}?${qs}` : base;
  }

  private buildHeaders(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    hasBody: boolean,
    accept: string,
    customHeaders?: Record<string, string>
  ): Record<string, string> {
    return {
      Accept: accept,
      // Cookie-authenticated changes must send this header or the API returns 403.
      ...(method !== 'GET' ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...customHeaders,
    };
  }

  private async handleErrorResponse(response: Response): Promise<never> {
    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const parsed = isJson
      ? await response.json().catch(() => null)
      : await response.text().catch(() => '');

    if (response.status === 401 && this.unauthorizedHandler) {
      this.unauthorizedHandler();
    }

    const errorPayload: ApiErrorPayload =
      typeof parsed === 'object' && parsed !== null
        ? {
            code:
              (parsed as ApiErrorPayload).code ?? `HTTP_${response.status}`,
            message:
              (parsed as ApiErrorPayload).message ??
              `Request failed with status ${response.status}.`,
            status: response.status,
            details: (parsed as ApiErrorPayload).details,
          }
        : {
            code: `HTTP_${response.status}`,
            message:
              typeof parsed === 'string' && parsed.trim()
                ? parsed
                : `Request failed with status ${response.status}.`,
            status: response.status,
          };

    throw new ApiError(errorPayload);
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    endpoint: string,
    body?: unknown,
    config?: ApiRequestConfig
  ): Promise<T> {
    if (!this.isConfigured()) {
      throw new BackendNotConnectedError(method, endpoint);
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      config?.timeoutMs ?? DEFAULT_TIMEOUT_MS
    );

    try {
      const response = await fetch(this.buildUrl(endpoint, config?.params), {
        method,
        credentials: 'include',
        headers: this.buildHeaders(
          method,
          body !== undefined,
          'application/json',
          config?.headers
        ),
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: config?.signal ?? controller.signal,
      });

      if (!response.ok) {
        await this.handleErrorResponse(response);
      }

      if (response.status === 204) {
        return undefined as T;
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        return (await response.json()) as T;
      }
      return (await response.text()) as T;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError({
          code: 'REQUEST_TIMEOUT',
          message:
            'The request timed out. Check that the server is running, then try again.',
        });
      }
      throw new ApiError({
        code: 'NETWORK_ERROR',
        message:
          error instanceof Error
            ? `Could not reach the server (${error.message}).`
            : 'Could not reach the server.',
      });
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  public async downloadBlob(
    endpoint: string,
    config?: ApiRequestConfig
  ): Promise<Blob> {
    if (!this.isConfigured()) {
      throw new BackendNotConnectedError('GET', endpoint);
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      config?.timeoutMs ?? DEFAULT_TIMEOUT_MS
    );

    try {
      const response = await fetch(this.buildUrl(endpoint, config?.params), {
        method: 'GET',
        credentials: 'include',
        headers: this.buildHeaders(
          'GET',
          false,
          'text/csv, application/octet-stream, */*',
          config?.headers
        ),
        signal: config?.signal ?? controller.signal,
      });

      if (!response.ok) {
        await this.handleErrorResponse(response);
      }

      return await response.blob();
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError({
          code: 'REQUEST_TIMEOUT',
          message: 'The download timed out. Try again with a narrower filter.',
        });
      }
      throw new ApiError({
        code: 'NETWORK_ERROR',
        message: 'Could not reach the server to download the file.',
      });
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  public get<T>(endpoint: string, config?: ApiRequestConfig): Promise<T> {
    return this.request<T>('GET', endpoint, undefined, config);
  }

  public post<T>(
    endpoint: string,
    body?: unknown,
    config?: ApiRequestConfig
  ): Promise<T> {
    return this.request<T>('POST', endpoint, body, config);
  }

  public put<T>(
    endpoint: string,
    body?: unknown,
    config?: ApiRequestConfig
  ): Promise<T> {
    return this.request<T>('PUT', endpoint, body, config);
  }

  public patch<T>(
    endpoint: string,
    body?: unknown,
    config?: ApiRequestConfig
  ): Promise<T> {
    return this.request<T>('PATCH', endpoint, body, config);
  }

  public delete<T>(endpoint: string, config?: ApiRequestConfig): Promise<T> {
    return this.request<T>('DELETE', endpoint, undefined, config);
  }
}

export const apiClient = new HttpApiClient();
