async function request<T = any>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const err = new Error(data?.error || `Ошибка запроса (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  me: () => request<import('./types').MeInfo>('/api/me'),
  login: (token: string) => request<{ ok: boolean }>('/api/login', { method: 'POST', body: JSON.stringify({ token }) }),
  requestCode: (email: string) => request<{ ok: boolean; emailHint: string; expiresInSec: number }>('/api/auth/request-code', { method: 'POST', body: JSON.stringify({ email }) }),
  verifyCode: (email: string, code: string) => request<{ ok: boolean; email: string }>('/api/auth/verify-code', { method: 'POST', body: JSON.stringify({ email, code }) }),
  testEmail: () => request<{ ok: boolean; to: string }>('/api/auth/test-email', { method: 'POST', body: JSON.stringify({}) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  tunnel: () => request<import('./types').TunnelInfo>('/api/tunnel'),
  setFunnel: (enabled: boolean) => request<{ ok: boolean; tunnel: import('./types').TunnelInfo }>('/api/tunnel/funnel', { method: 'POST', body: JSON.stringify({ enabled }) }),
  snapshot: () => request<{ projects: any[]; system: any }>('/api/snapshot'),
  start: (id: string) => request(`/api/projects/${id}/start`, { method: 'POST' }),
  stop: (id: string) => request(`/api/projects/${id}/stop`, { method: 'POST' }),
  restart: (id: string) => request(`/api/projects/${id}/restart`, { method: 'POST' }),
  clearLogs: (id: string) => request(`/api/projects/${id}/clear-logs`, { method: 'POST' }),
  startAll: () => request('/api/start-all', { method: 'POST' }),
  stopAll: () => request('/api/stop-all', { method: 'POST' }),
  addProject: (data: any) => request('/api/projects', { method: 'POST', body: JSON.stringify(data) }),
  updateProject: (id: string, data: any) => request(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteProject: (id: string) => request(`/api/projects/${id}`, { method: 'DELETE' }),
  detect: (path: string) => request<any>('/api/detect', { method: 'POST', body: JSON.stringify({ path }) }),
  pickFolder: () => request<{ path: string }>('/api/pick-folder', { method: 'POST' }),
  qr: (url: string) => request<{ dataUrl: string }>(`/api/qr?url=${encodeURIComponent(url)}`),
};
