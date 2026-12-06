import type { PaginationMetaDto } from '@grand-market/shared';

export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  meta?: PaginationMetaDto;
  error?: {
    code: string;
    message: string;
    details?: Array<{ path?: string; message: string }> | unknown;
  };
}

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export function getCookieValue(name: string): string | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const cookies = document.cookie.split(';');
  for (const part of cookies) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    if (key === name) {
      return decodeURIComponent(trimmed.slice(eqIndex + 1).trim());
    }
  }
  return null;
}

export interface ApiFetchOptions extends RequestInit {
  accessToken?: string | null;
  includeCsrf?: boolean;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<{ status: number; body: ApiEnvelope<T> }> {
  const { accessToken, includeCsrf, headers: customHeaders, ...rest } = options;

  const headers = new Headers(customHeaders);
  if (!headers.has('Content-Type') && rest.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (includeCsrf) {
    const csrf = getCookieValue('gm_csrf_token');
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    credentials: 'include',
    headers,
  });

  const text = await res.text();
  let body: ApiEnvelope<T>;
  try {
    body = JSON.parse(text) as ApiEnvelope<T>;
  } catch {
    body = {
      success: false,
      error: {
        code: 'INVALID_RESPONSE',
        message: res.ok ? 'Unexpected response format' : `Request failed (${res.status})`,
      },
    };
  }
  return { status: res.status, body };
}
