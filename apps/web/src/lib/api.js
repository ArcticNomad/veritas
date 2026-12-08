import { createApi } from '@veritas/ui';

/** '' in dev (Vite proxies /api), 'https://api.your-domain' in production. */
export const API_ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const api = createApi({ origin: API_ORIGIN, prefix: '/api' });
export const apiUrl = api.url;
