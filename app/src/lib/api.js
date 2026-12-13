// Same origin: the API is served by this Next.js app at /api. NEXT_PUBLIC_API_URL can still point elsewhere.
const BASE_URL = process.env.NEXT_PUBLIC_API_URL || '/api';

const getToken = () =>
  typeof window !== 'undefined' ? localStorage.getItem('hmas_token') : null;

// Access tokens are short-lived; the HttpOnly refresh cookie (7 days) gets a new one.
// One shared refresh at a time, so parallel 401s don't each rotate the token.
let refreshing = null;
const refreshAccessToken = () => {
  if (!refreshing) {
    refreshing = fetch(`${BASE_URL}/v1/auth/refresh-token`, { method: 'POST', credentials: 'include' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.accessToken) return null;
        localStorage.setItem('hmas_token', data.accessToken);
        return data.accessToken;
      })
      .catch(() => null)
      .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  }
  return refreshing;
};

const isAuthCall = (path) => path.includes('/auth/login') || path.includes('/auth/refresh-token');

const sendToLogin = () => {
  localStorage.removeItem('hmas_token');
  localStorage.removeItem('hmas_user');
  // Plain module (not a component), so the router hook is not available here: a full reload to /login also clears client state.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = '/login';
};

const send = (method, path, body, options, token) => {
  const auth = token ? { Authorization: `Bearer ${token}` } : {};
  return fetch(`${BASE_URL}${path}`, {
    method,
    headers: options.isFormData ? auth : { 'Content-Type': 'application/json', ...auth },
    body: options.isFormData ? body : body ? JSON.stringify(body) : undefined,
    credentials: 'include',
  });
};

// fetch with one silent token refresh + retry on 401; only then fall back to the login page.
const authedFetch = async (method, path, body, options = {}) => {
  let res = await send(method, path, body, options, getToken());
  if (res.status === 401 && typeof window !== 'undefined' && !isAuthCall(path)) {
    const fresh = await refreshAccessToken();
    if (fresh) res = await send(method, path, body, options, fresh);
    if (res.status === 401) { sendToLogin(); return null; }
  }
  return res;
};

const request = async (method, path, body, options = {}) => {
  const res = await authedFetch(method, path, body, options);
  if (!res) return;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed with status ${res.status}`);
  return data;
};

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  put: (path, body) => request('PUT', path, body),
  patch: (path, body) => request('PATCH', path, body),
  delete: (path) => request('DELETE', path),
  upload: (path, formData) => request('POST', path, formData, { isFormData: true }),
  download: async (path) => {
    const res = await authedFetch('GET', path);
    if (!res) throw new Error('Session expired. Please sign in again.');
    if (!res.ok) { const data = await res.json().catch(() => ({})); throw new Error(data.message || 'Download failed'); }
    return res.blob();
  },
};
