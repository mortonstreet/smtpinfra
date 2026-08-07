/* eslint-disable @typescript-eslint/no-explicit-any */

import { env } from './config';

const extractError = (body: any, statusText: string): string =>
  body?.error || body?.message || statusText;

/**
 * The app and the API live on different origins (app.smtpinfra.com vs
 * api.smtpinfra.com), so Clerk's session cookie is not sent on API calls and the
 * token has to travel in the Authorization header instead.
 *
 * Read off the global Clerk instance rather than the useAuth() hook because these
 * helpers are plain functions called from ~25 query hooks; taking the token here
 * keeps token handling in one place instead of threading it through every caller.
 */
const getClerkToken = async (): Promise<string | null> => {
  if (typeof window === 'undefined') return null;

  const clerk = (window as any).Clerk;
  if (!clerk) return null;

  try {
    // Clerk loads asynchronously; on a cold navigation the first call can land
    // before the session is ready.
    if (typeof clerk.load === 'function' && !clerk.loaded) {
      await clerk.load();
    }
    return (await clerk.session?.getToken()) ?? null;
  } catch {
    return null;
  }
};

const buildHeaders = async (extra?: HeadersInit): Promise<HeadersInit> => {
  const token = await getClerkToken();

  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};

const handle = async <T>(response: Response, allowEmpty = false): Promise<T> => {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(extractError(body, response.statusText));
  }

  if (
    allowEmpty &&
    (response.status === 204 || response.headers.get('content-length') === '0')
  ) {
    return undefined as unknown as T;
  }

  return response.json();
};

export const get = async <T>(url: string, options?: RequestInit): Promise<T> => {
  const response = await fetch(`${env.API_URL.toString()}${url}`, {
    ...options,
    method: 'GET',
    credentials: 'include',
    headers: await buildHeaders(options?.headers),
  });
  return handle<T>(response);
};

const withBody =
  (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', allowEmpty = false) =>
  async <T>(url: string, data?: any, options?: RequestInit): Promise<T> => {
    const response = await fetch(`${env.API_URL.toString()}${url}`, {
      ...options,
      method,
      body: data ? JSON.stringify(data) : undefined,
      credentials: 'include',
      headers: await buildHeaders({
        'Content-Type': 'application/json',
        ...options?.headers,
      }),
    });
    return handle<T>(response, allowEmpty);
  };

export const post = withBody('POST');
export const put = withBody('PUT');
export const patch = withBody('PATCH');
export const del = withBody('DELETE', true);
