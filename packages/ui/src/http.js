export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Small fetch wrapper.
 *  origin: '' for same-origin (dev proxy) or 'https://api.example.com' in production.
 *  prefix: path prefix on the API, e.g. '/api' or '/api/admin'.
 * Cookies are sent cross-subdomain (credentials: 'include'); the custom header is our CSRF guard.
 */
export function createApi({ origin = '', prefix = '/api' } = {}) {
  const base = `${origin}${prefix}`;
  async function request(method, url, body, { form = false } = {}) {
    const headers = { 'X-Requested-With': 'veritas' };
    let payload;
    if (body !== undefined) {
      if (form) payload = body;
      else {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
    }
    let res;
    try {
      res = await fetch(`${base}${url}`, { method, headers, body: payload, credentials: 'include' });
    } catch {
      throw new ApiError(0, 'Cannot reach the server. Check your connection.');
    }
    const isJson = res.headers.get('content-type')?.includes('application/json');
    const data = isJson ? await res.json() : await res.text();
    if (!res.ok) throw new ApiError(res.status, (isJson && data?.error) || `Request failed (${res.status})`);
    return data;
  }
  return {
    base,
    /** absolute URL for <img>, <iframe>, <a href> */
    url: (u) => `${base}${u}`,
    get: (u) => request('GET', u),
    post: (u, b = {}) => request('POST', u, b),
    put: (u, b = {}) => request('PUT', u, b),
    patch: (u, b = {}) => request('PATCH', u, b),
    del: (u) => request('DELETE', u),
    upload: (u, formData) => request('POST', u, formData, { form: true }),
  };
}
