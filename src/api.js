const configuredApi = import.meta.env.VITE_API_URL;
export const API_URL = configuredApi || 'http://localhost/PetAdoption/api.php';
export const SITE_URL = API_URL.slice(0, API_URL.lastIndexOf('/'));
let csrfToken = '';

export function setCsrfToken(token) {
  csrfToken = token || '';
}

export function photoUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${SITE_URL}/${path.replace(/^\/+/, '')}`;
}

export class ApiError extends Error {
  constructor(message, status = 0, details = null) {
    super(message);
    this.name = 'ApiError';
    this.error = message;
    this.status = status;
    this.details = details;
    this.requestId = details?.request_id || null;
  }
}

export async function api(action, options = {}) {
  const { method = 'GET', data, params } = options;
  const url = new URL(API_URL);
  url.searchParams.set('action', action);
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) url.searchParams.set(key, value);
  });
  const headers = {};
  let body;
  if (data instanceof FormData) {
    body = data;
  } else if (data !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(data);
  }
  if (!['GET', 'HEAD'].includes(method)) headers['X-CSRF-Token'] = csrfToken;
  let response;
  try {
    response = await fetch(url, { method, headers, body, credentials: 'include' });
  } catch {
    throw new ApiError('Unable to connect to the server. Check your connection and try again.');
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new ApiError(
      'The server returned an invalid response.',
      response.status,
    );
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new ApiError(
      'The server returned an invalid response.',
      response.status,
    );
  }
  if (result.csrf_token) setCsrfToken(result.csrf_token);
  if (!response.ok) {
    const message = response.status === 419
      ? 'Your session has expired. Please sign in again.'
      : response.status === 429
        ? 'Too many requests. Please wait a moment and try again.'
        : response.status >= 500
          ? 'The service is temporarily unavailable. Please try again.'
          : typeof result.error === 'string' && result.error
            ? result.error
            : 'The request could not be completed.';
    throw new ApiError(
      message,
      response.status,
      result,
    );
  }
  return result;
}
