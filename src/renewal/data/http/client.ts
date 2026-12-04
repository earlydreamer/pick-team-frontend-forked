import { DataError, type DataErrorCode } from '../ports';

const TOKEN_KEY = 'auth_token';
const REFRESH_TOKEN_KEY = 'refresh_token';

export interface TokenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface HttpClientOptions {
  /** 예: ''(상대 경로 /api 프록시) 또는 'http://localhost:8080' */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  storage?: TokenStorage;
}

interface ApiEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
}

interface RefreshResponseData {
  accessToken?: string;
  refreshToken?: string;
}

const KNOWN_ERROR_CODES = new Set<DataErrorCode>([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'GONE',
  'CONFLICT',
  'INVALID',
  'CARD_REQUIRED',
  'NETWORK',
  'UNKNOWN',
]);

const createMemoryStorage = (): TokenStorage => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
};

const defaultStorage = (): TokenStorage => {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return createMemoryStorage();
};

/**
 * VITE_API_BASE_URL이 'http://localhost:8081/api' 또는 'http://localhost:8081' 둘 중 무엇이든
 * 끝 슬래시와 '/api' 접미사를 정규화해 '/api/...' 경로와 중복되지 않게 맞춘다.
 */
export const normalizeBaseUrl = (raw?: string): string => {
  if (!raw) return '';
  return raw.trim().replace(/\/+$/, '').replace(/\/api$/i, '');
};

export const mapStatusToErrorCode = (status: number): DataErrorCode => {
  switch (status) {
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 410:
      return 'GONE';
    case 400:
    case 422:
      return 'INVALID';
    default:
      return 'UNKNOWN';
  }
};

export const parseErrorBody = async (response: Response): Promise<DataError> => {
  const status = response.status;
  let body: Record<string, unknown> | null = null;
  let rawText = '';

  try {
    rawText = await response.text();
    if (rawText) {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        body = parsed as Record<string, unknown>;
      }
    }
  } catch {
    // JSON이 아니면 원문 텍스트로 폴백
  }

  const extensions = (body?.extensions && typeof body.extensions === 'object' ? body.extensions : null) as
    | Record<string, unknown>
    | null;
  const rawErrorCode =
    (typeof extensions?.errorCode === 'string' && extensions.errorCode) ||
    (typeof body?.errorCode === 'string' && body.errorCode) ||
    (typeof body?.code === 'string' && body.code) ||
    '';

  const code: DataErrorCode = KNOWN_ERROR_CODES.has(rawErrorCode as DataErrorCode)
    ? (rawErrorCode as DataErrorCode)
    : mapStatusToErrorCode(status);

  const message =
    (typeof body?.detail === 'string' && body.detail) ||
    (typeof body?.message === 'string' && body.message) ||
    (typeof body?.title === 'string' && body.title) ||
    (rawText && rawText.length < 300 ? rawText : '') ||
    `요청 처리에 실패했어요. (HTTP ${status})`;

  return new DataError(message, code);
};

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  /** true이면 Authorization 헤더와 401 자동 리프레시를 생략한다 */
  anonymous?: boolean;
}

export interface HttpClient {
  readonly baseUrl: string;
  getAccessToken(): string | null;
  getRefreshToken(): string | null;
  setTokens(accessToken?: string | null, refreshToken?: string | null): void;
  clearTokens(): void;
  /** ApiResponse<T> ({ success, message, data }) 언랩 요청 */
  api<T>(path: string, options?: RequestOptions): Promise<T>;
  /** 원시 JSON / 204 응답 요청 (레거시 컨트롤러용) */
  raw<T>(path: string, options?: RequestOptions): Promise<T>;
}

export const createHttpClient = (options: HttpClientOptions = {}): HttpClient => {
  const baseUrl = normalizeBaseUrl(
    options.baseUrl ?? (typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_API_BASE_URL as string | undefined) : undefined),
  );
  const fetchImpl = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const storage = options.storage ?? defaultStorage();

  let refreshPromise: Promise<boolean> | null = null;

  const getAccessToken = () => storage.getItem(TOKEN_KEY);
  const getRefreshToken = () => storage.getItem(REFRESH_TOKEN_KEY);

  const setTokens = (accessToken?: string | null, refreshToken?: string | null) => {
    if (accessToken && accessToken !== 'undefined' && accessToken !== 'null') {
      storage.setItem(TOKEN_KEY, accessToken);
    }
    if (refreshToken && refreshToken !== 'undefined' && refreshToken !== 'null') {
      storage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    }
  };

  const clearTokens = () => {
    storage.removeItem(TOKEN_KEY);
    storage.removeItem(REFRESH_TOKEN_KEY);
  };

  const buildUrl = (path: string, query?: RequestOptions['query']) => {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${baseUrl}${cleanPath}`;
    if (!query) return url;
    const params = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        params.set(k, String(v));
      }
    });
    const qs = params.toString();
    return qs ? `${url}?${qs}` : url;
  };

  const tryRefresh = async (): Promise<boolean> => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) return false;

    if (!refreshPromise) {
      refreshPromise = (async () => {
        try {
          const res = await fetchImpl(buildUrl('/api/auth/refresh'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken }),
          });
          if (!res.ok) {
            clearTokens();
            return false;
          }
          const json = (await res.json()) as ApiEnvelope<RefreshResponseData>;
          const data = json.data;
          if (!data?.accessToken) {
            clearTokens();
            return false;
          }
          setTokens(data.accessToken, data.refreshToken ?? refreshToken);
          return true;
        } catch {
          return false;
        } finally {
          refreshPromise = null;
        }
      })();
    }

    return refreshPromise;
  };

  const send = async (path: string, req: RequestOptions = {}, retried = false): Promise<Response> => {
    const isFormData = typeof FormData !== 'undefined' && req.body instanceof FormData;
    const headers: Record<string, string> = {
      ...(!isFormData && req.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...req.headers,
    };

    if (!req.anonymous) {
      const token = getAccessToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    const init: RequestInit = {
      method: req.method ?? 'GET',
      headers,
      body: req.body === undefined ? undefined : isFormData ? (req.body as FormData) : JSON.stringify(req.body),
    };

    let response: Response;
    try {
      response = await fetchImpl(buildUrl(path, req.query), init);
    } catch {
      throw new DataError('서버에 연결하지 못했어요. 네트워크 상태를 확인해 주세요.', 'NETWORK');
    }

    if (
      response.status === 401 &&
      !retried &&
      !req.anonymous &&
      !path.includes('/api/auth/login') &&
      !path.includes('/api/auth/refresh')
    ) {
      const refreshed = await tryRefresh();
      if (refreshed) {
        return send(path, req, true);
      }
    }

    if (!response.ok) {
      throw await parseErrorBody(response);
    }

    return response;
  };

  const parseJsonBody = async <T>(response: Response): Promise<T> => {
    if (response.status === 204) {
      return undefined as T;
    }
    const text = await response.text();
    if (!text) {
      return undefined as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  };

  const raw = async <T>(path: string, req?: RequestOptions): Promise<T> => {
    const response = await send(path, req);
    return parseJsonBody<T>(response);
  };

  const api = async <T>(path: string, req?: RequestOptions): Promise<T> => {
    const response = await send(path, req);
    const body = await parseJsonBody<ApiEnvelope<T> | T>(response);
    if (body && typeof body === 'object' && 'data' in body && 'success' in body) {
      return (body as ApiEnvelope<T>).data as T;
    }
    return body as T;
  };

  return {
    baseUrl,
    getAccessToken,
    getRefreshToken,
    setTokens,
    clearTokens,
    api,
    raw,
  };
};
