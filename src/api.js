// Authenticated API helper attaching JWT Bearer token for RBAC

export function getAuthToken() {
  return sessionStorage.getItem('cicr_jwt_token') || '';
}

export function setAuthSession(token, user) {
  sessionStorage.setItem('cicr_auth', 'true');
  sessionStorage.setItem('cicr_jwt_token', token);
  sessionStorage.setItem('cicr_user_role', JSON.stringify(user));
}

export function clearAuthSession() {
  sessionStorage.removeItem('cicr_auth');
  sessionStorage.removeItem('cicr_jwt_token');
  sessionStorage.removeItem('cicr_user_role');
}

export async function apiFetch(url, options = {}) {
  const token = getAuthToken();
  const headers = {
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, { ...options, headers });
  return res;
}
