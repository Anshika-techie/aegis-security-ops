const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:5000/api').replace(/\/+$/, '');
const TOKEN_KEY = 'aegis.accessToken';

export function getAccessToken() {
  return window.sessionStorage.getItem(TOKEN_KEY);
}

export function setAccessToken(token) {
  window.sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearAccessToken() {
  window.sessionStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest(path, { method = 'GET', body, authenticated = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = authenticated ? getAccessToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Unable to reach the Aegis API. Check that the backend is running.');
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 403 && payload.attackType) {
      window.dispatchEvent(
        new CustomEvent('aegis:request-blocked', {
          detail: { attackType: payload.attackType },
        }),
      );
    }
    if (response.status === 401 && authenticated && token) {
      clearAccessToken();
      window.dispatchEvent(new Event('aegis:auth-expired'));
    }
    const error = new Error(payload.error ?? 'The request could not be completed.');
    error.status = response.status;
    error.attackType = payload.attackType;
    throw error;
  }
  return payload;
}
