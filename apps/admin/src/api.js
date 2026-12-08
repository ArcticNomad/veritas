import { createApi } from '@veritas/ui';

export const API_ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const api = createApi({ origin: API_ORIGIN, prefix: '/api/admin' });
export const adminUrl = api.url;
