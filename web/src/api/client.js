// API client. The website calls the API with relative /api paths (Section 6.6,
// rule 2): the dev server and Netlify forward them, so cookies stay first-party.

export class ApiError extends Error {
  constructor(status, code, message, fields = [], requestId = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields || [];
    this.requestId = requestId;
  }
}

// ---------- 'waking the server' tracker (M-R18) ----------
let slowCount = 0;
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
export const slowStore = {
  subscribe(l) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => slowCount > 0,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function api(path, { method = 'GET', body, signal, headers = {} } = {}) {
  let marked = false;
  const timer = setTimeout(() => {
    marked = true;
    slowCount += 1;
    emit();
  }, 4000);
  try {
    // Free API instances sleep when idle; GET requests retry while the server wakes.
    for (let attempt = 0; ; attempt += 1) {
      let res;
      try {
        res = await fetch(`/api${path}`, {
          method,
          headers: body !== undefined ? { 'content-type': 'application/json', ...headers } : headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          credentials: 'same-origin',
          signal,
        });
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        if (method === 'GET' && attempt < 2) {
          await sleep(3000);
          continue;
        }
        throw new ApiError(0, 'NETWORK', 'We could not reach the clinic server. Check your connection and try again.');
      }
      if (method === 'GET' && [502, 503, 504].includes(res.status) && attempt < 6 && !path.startsWith('/health')) {
        await sleep(5000);
        continue;
      }
      if (res.status === 204) return null;
      const type = res.headers.get('content-type') || '';
      const data = type.includes('application/json') ? await res.json().catch(() => null) : await res.text();
      if (!res.ok) {
        const e = data?.error || {};
        throw new ApiError(res.status, e.code || 'ERROR', e.message || 'Something went wrong. Please try again.', e.fields, e.requestId);
      }
      return data;
    }
  } finally {
    clearTimeout(timer);
    if (marked) {
      slowCount -= 1;
      emit();
    }
  }
}

export const get = (path, opts) => api(path, opts);
export const post = (path, body, opts) => api(path, { ...opts, method: 'POST', body: body ?? {} });
export const put = (path, body) => api(path, { method: 'PUT', body });
export const patch = (path, body) => api(path, { method: 'PATCH', body });
export const del = (path) => api(path, { method: 'DELETE' });

/** Multipart upload (files go to the API, which sends them to Cloudinary). */
export async function upload(path, formData) {
  const res = await fetch(`/api${path}`, { method: 'POST', body: formData, credentials: 'same-origin' });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error || {};
    throw new ApiError(res.status, e.code, e.message || 'Upload failed.', e.fields, e.requestId);
  }
  return data;
}
