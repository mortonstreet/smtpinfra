/* eslint-disable @typescript-eslint/no-explicit-any */

import { env } from './config';

const extractError = (body: any, statusText: string): string =>
  body?.error || body?.message || statusText;

export const get = <T>(url: string, options?: RequestInit): Promise<T> =>
  fetch(`${env.API_URL.toString()}${url}`, { ...options, method: 'GET', credentials: 'include' }).then(async response => {
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(extractError(body, response.statusText));
    }
    return response.json();
  });

export const post = <T>(url: string, data?: any, options?: RequestInit): Promise<T> =>
  fetch(`${env.API_URL.toString()}${url}`, { 
    ...options, 
    method: 'POST', 
    body: data ? JSON.stringify(data) : undefined, 
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  }).then(async response => {
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(extractError(body, response.statusText));
    }
    return response.json();
  });

export const put = <T>(url: string, data?: any, options?: RequestInit): Promise<T> =>
  fetch(`${env.API_URL.toString()}${url}`, { 
    ...options, 
    method: 'PUT', 
    body: data ? JSON.stringify(data) : undefined, 
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  }).then(async response => {
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(extractError(body, response.statusText));
    }
    return response.json();
  });

export const patch = <T>(url: string, data?: any, options?: RequestInit): Promise<T> =>
  fetch(`${env.API_URL.toString()}${url}`, {
    ...options,
    method: 'PATCH',
    body: data ? JSON.stringify(data) : undefined,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  }).then(async response => {
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(extractError(body, response.statusText));
    }
    return response.json();
  });

export const del = <T>(url: string, data?: any, options?: RequestInit): Promise<T> =>
  fetch(`${env.API_URL.toString()}${url}`, {
    ...options,
    method: 'DELETE',
    body: data ? JSON.stringify(data) : undefined,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  }).then(async response => {
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(extractError(body, response.statusText));
    }
    if (response.status === 204 || response.headers.get('content-length') === '0') {
      return undefined as unknown as T;
    }
    return response.json();
  });