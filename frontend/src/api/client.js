const API_BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getHealth: () => request('/health'),
  getStats: () => request('/stats'),

  getLeads: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        qs.set(k, String(v));
      }
    });
    return request(`/leads?${qs.toString()}`);
  },

  updateLead: (id, body) =>
    request(`/leads/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  deleteLead: (id) => request(`/leads/${id}`, { method: 'DELETE' }),

  getExportUrl: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        qs.set(k, String(v));
      }
    });
    return `${API_BASE}/leads/export?${qs.toString()}`;
  },

  getWatchlist: () => request('/watchlist'),
  addWatchlistUrl: (body) =>
    request('/watchlist', { method: 'POST', body: JSON.stringify(body) }),
  updateWatchlistUrl: (id, body) =>
    request(`/watchlist/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteWatchlistUrl: (id) => request(`/watchlist/${id}`, { method: 'DELETE' }),

  getRuns: () => request('/runs'),
  triggerScanNow: (body = {}) =>
    request('/runs/trigger', { method: 'POST', body: JSON.stringify(body) }),
  ingestRawPaste: (body) =>
    request('/runs/raw-paste', { method: 'POST', body: JSON.stringify(body) }),

  getSettings: () => request('/settings'),
  updateSettings: (body) =>
    request('/settings', { method: 'PUT', body: JSON.stringify(body) }),

  launchPlaywrightLogin: (platform = 'instagram') =>
    request('/playwright/launch-login', {
      method: 'POST',
      body: JSON.stringify({ platform }),
    }),
};
