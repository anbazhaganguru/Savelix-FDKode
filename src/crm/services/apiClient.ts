export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  public code: string;
  public status: number;
  public details?: unknown;

  constructor(status: number, message: string, code: string = 'UNKNOWN_ERROR', details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let inMemoryCsrfToken: string | null = null;

export function setClientCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getClientCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

/**
 * Resolves the API Base URL from Vite or Process environment variables.
 * In local development, returns empty string to preserve relative path / Vite proxying.
 */
export function getCrmApiBaseUrl(): string {
  const envUrl =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
    (typeof process !== 'undefined' && process.env?.VITE_API_BASE_URL);

  if (envUrl && typeof envUrl === 'string' && envUrl.trim() !== '') {
    return envUrl.trim().replace(/\/+$/, '');
  }
  return '';
}

/**
 * Builds the canonical API endpoint URL.
 * Automatically handles deduplication of '/api/v1' when VITE_API_BASE_URL includes it.
 */
export function buildApiUrl(endpoint: string): string {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    return endpoint;
  }

  const base = getCrmApiBaseUrl();
  if (!base) {
    return endpoint;
  }

  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  if (base.endsWith('/api/v1') && cleanEndpoint.startsWith('/api/v1/')) {
    return `${base}${cleanEndpoint.substring('/api/v1'.length)}`;
  }

  if (base.endsWith('/api') && cleanEndpoint.startsWith('/api/')) {
    return `${base}${cleanEndpoint.substring('/api'.length)}`;
  }

  return `${base}${cleanEndpoint}`;
}

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const url = buildApiUrl(endpoint);
  
  const headers = new Headers(options.headers || {});
  
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Attach in-memory CSRF token for state-mutating methods
  const method = (options.method || 'GET').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }

  const config: RequestInit = {
    ...options,
    headers,
    credentials: 'include' // Always send/receive HttpOnly cookies
  };

  try {
    const res = await fetch(url, config);

    // Extract CSRF token from header if refreshed by server
    const responseCsrf = res.headers.get('X-CSRF-Token');
    if (responseCsrf) {
      setClientCsrfToken(responseCsrf);
    }

    if (res.status === 204) {
      return {} as T;
    }

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson ? await res.json() : await res.text();

    if (!res.ok) {
      const code = data?.error?.code || `HTTP_${res.status}`;
      const message = data?.error?.message || res.statusText || 'Request failed';
      const details = data?.error?.details;
      throw new ApiError(res.status, message, code, details);
    }

    return data as T;
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      throw err;
    }
    const isPreview =
      (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE === 'true') ||
      (typeof process !== 'undefined' && process.env?.VITE_PREVIEW_MODE === 'true');
    const message = isPreview
      ? 'Static Preview Mode: Backend API server is not connected. Database operations are disabled.'
      : err instanceof Error ? err.message : 'Network error or service unreachable';
    throw new ApiError(0, message, 'NETWORK_ERROR');
  }
}

