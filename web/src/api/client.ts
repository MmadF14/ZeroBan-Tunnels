import { Tunnel, Forward, TunnelHealth, SystemEvent, PreviewResponse, ApplyResponse, VerifyResponse, PMTUResult, TCPResult, TracerouteHop, ClockSkewResult, BanReport, ConntrackStats, SoakResult, StartSoakRequest, Method, LoginResponse, BenchmarkReport, CheckPortResponse } from '../types';
import { detectPanelBasePath } from '../utils/routing';

function detectBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  return detectPanelBasePath(window.location.pathname);
}

class ApiClient {
  private baseUrl = detectBaseUrl();

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/$/, '');
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && options.body) {
      headers.set('Content-Type', 'application/json');
    }

    const token = localStorage.getItem('zb_token');
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(url, {
      ...options,
      headers,
      credentials: 'same-origin',
    });

    if (res.status === 401) {
      localStorage.removeItem('zb_token');
      window.dispatchEvent(new Event('zb_unauthorized'));
      throw new Error('Unauthorized');
    }

    if (!res.ok) {
      let errMsg = `Request failed: ${res.statusText}`;
      try {
        const data = await res.json();
        if (data.error) errMsg = data.error;
      } catch {
        // ignore json parse error
      }
      throw new Error(errMsg);
    }

    return res.json();
  }

  // Auth
  async login(password: string, username = 'admin'): Promise<LoginResponse> {
    const data = await this.request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (data.token) {
      localStorage.setItem('zb_token', data.token);
    }
    return data;
  }

  async verify2FA(challengeId: string, code: string): Promise<LoginResponse> {
    const data = await this.request<LoginResponse>('/api/auth/2fa', {
      method: 'POST',
      body: JSON.stringify({ challenge_id: challengeId, code }),
    });
    if (data.token) {
      localStorage.setItem('zb_token', data.token);
    }
    return data;
  }

  async resend2FA(challengeId: string): Promise<{ message: string }> {
    return this.request<{ message: string }>('/api/auth/2fa/resend', {
      method: 'POST',
      body: JSON.stringify({ challenge_id: challengeId }),
    });
  }

  async logout() {
    try {
      await this.request('/api/auth/logout', { method: 'POST' });
    } finally {
      localStorage.removeItem('zb_token');
    }
  }

  async me() {
    return this.request<{ username: string; authenticated: boolean }>('/api/auth/me');
  }

  // Tunnels
  async listTunnels(): Promise<Tunnel[]> {
    const res = await this.request<Tunnel[]>('/api/tunnels');
    return Array.isArray(res) ? res : [];
  }

  async getTunnel(id: number): Promise<Tunnel> {
    return this.request<Tunnel>(`/api/tunnels/${id}`);
  }

  async getTunnelMetrics(id: number, hours = 24): Promise<Array<{
    id?: number;
    tunnel_id: number;
    at: string;
    rx_bytes: number;
    tx_bytes: number;
    rtt_ms: number;
    loss_pct: number;
    up: boolean;
  }>> {
    const res = await this.request<any[]>(`/api/tunnels/${id}/metrics?hours=${hours}`);
    return Array.isArray(res) ? res : [];
  }

  async syncTunnelConfig(id: number, payload: {
    method?: string;
    port?: number;
    mtu?: number;
    sni?: string;
    profile?: string;
    rollback_sec?: number;
  }): Promise<{ synced: boolean; rollback_sec?: number; message?: string }> {
    return this.request(`/api/tunnels/${id}/sync`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async createTunnel(tunnel: any): Promise<Tunnel & { link?: string }> {
    return this.request<Tunnel & { link?: string }>('/api/tunnels', {
      method: 'POST',
      body: JSON.stringify(tunnel),
    });
  }

  async updateTunnel(id: number, tunnel: Partial<Tunnel>): Promise<Tunnel> {
    return this.request<Tunnel>(`/api/tunnels/${id}`, {
      method: 'PUT',
      body: JSON.stringify(tunnel),
    });
  }

  async deleteTunnel(id: number) {
    return this.request(`/api/tunnels/${id}`, { method: 'DELETE' });
  }

  async restartTunnel(id: number): Promise<{ status: string; name: string; message: string }> {
    return this.request<{ status: string; name: string; message: string }>(`/api/tunnels/${id}/restart`, {
      method: 'POST',
    });
  }

  async getPairLink(id: number): Promise<{ link: string }> {
    return this.request<{ link: string }>(`/api/tunnels/${id}/pair`);
  }

  async getAmneziaWGConfig(id: number): Promise<{ tunnel: string; method: string; filename: string; config: string; params: any }> {
    return this.request<{ tunnel: string; method: string; filename: string; config: string; params: any }>(`/api/tunnels/${id}/amneziawg-config`);
  }

  async pairTunnel(link: string): Promise<Tunnel> {
    return this.request<Tunnel>('/api/tunnels/pair', {
      method: 'POST',
      body: JSON.stringify({ link }),
    });
  }

  // Port Conflict Check
  async checkPort(port: number, excludeTunnelId?: number): Promise<CheckPortResponse> {
    const q = new URLSearchParams({ port: String(port) });
    if (excludeTunnelId) q.append('exclude_tunnel_id', String(excludeTunnelId));
    return this.request<CheckPortResponse>(`/api/ports/check?${q.toString()}`);
  }

  // Forwards
  async listForwards(tunnelId?: number): Promise<Forward[]> {
    const q = tunnelId ? `?tunnel_id=${tunnelId}` : '';
    const res = await this.request<Forward[]>(`/api/forwards${q}`);
    return Array.isArray(res) ? res : [];
  }

  async createForward(forward: Partial<Forward>): Promise<Forward> {
    return this.request<Forward>('/api/forwards', {
      method: 'POST',
      body: JSON.stringify(forward),
    });
  }

  async deleteForward(id: number) {
    return this.request(`/api/forwards/${id}`, { method: 'DELETE' });
  }

  // Health & Events
  async getHealth(): Promise<TunnelHealth[]> {
    const res = await this.request<TunnelHealth[]>('/api/health');
    return Array.isArray(res) ? res : [];
  }

  async listEvents(limit = 100): Promise<SystemEvent[]> {
    const res = await this.request<SystemEvent[]>(`/api/events?limit=${limit}`);
    return Array.isArray(res) ? res : [];
  }

  // Diagnostics
  async checkPMTU(target: string, min = 1200, max = 1500): Promise<PMTUResult> {
    return this.request<PMTUResult>('/api/diag/pmtu', {
      method: 'POST',
      body: JSON.stringify({ target, min_mtu: min, max_mtu: max }),
    });
  }

  async checkTCP(target: string): Promise<TCPResult> {
    return this.request<TCPResult>('/api/diag/tcp', {
      method: 'POST',
      body: JSON.stringify({ target }),
    });
  }

  async runTraceroute(target: string, maxHops = 15): Promise<TracerouteHop[]> {
    return this.request<TracerouteHop[]>('/api/diag/traceroute', {
      method: 'POST',
      body: JSON.stringify({ target, max_hops: maxHops }),
    });
  }

  async checkBan(peerIP: string): Promise<BanReport> {
    return this.request<BanReport>('/api/diag/ban-check', {
      method: 'POST',
      body: JSON.stringify({ peer_ip: peerIP }),
    });
  }

  async getConntrack(): Promise<ConntrackStats> {
    return this.request<ConntrackStats>('/api/diag/conntrack');
  }

  // Soak Testing
  async listSoak(method?: Method): Promise<SoakResult[]> {
    const q = method ? `?method=${method}` : '';
    const res = await this.request<SoakResult[]>(`/api/diag/soak${q}`);
    return Array.isArray(res) ? res : [];
  }

  async startSoak(req: StartSoakRequest): Promise<SoakResult> {
    return this.request<SoakResult>('/api/diag/soak/start', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  async stopSoak(id: number): Promise<{ status: string }> {
    return this.request<{ status: string }>(`/api/diag/soak/${id}/stop`, {
      method: 'POST',
    });
  }

  async deleteSoak(id: number): Promise<{ status: string }> {
    return this.request<{ status: string }>(`/api/diag/soak/${id}`, {
      method: 'DELETE',
    });
  }

  // Settings
  async getSettings(): Promise<Record<string, string>> {
    return this.request<Record<string, string>>('/api/settings');
  }

  async updateSetting(key: string, value: string): Promise<any> {
    return this.request('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ key, value }),
    });
  }

  async sendTestAlert(): Promise<{ status: string; message: string }> {
    return this.request<{ status: string; message: string }>('/api/settings/test-alert', {
      method: 'POST',
    });
  }

  // Backup & Restore
  async downloadBackup(): Promise<Blob> {
    const url = `${this.baseUrl}/api/backup`;
    const headers = new Headers();
    const token = localStorage.getItem('zb_token');
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(url, { headers, credentials: 'same-origin' });
    if (!res.ok) throw new Error('Download backup failed');
    return res.blob();
  }

  async restoreBackup(file: File): Promise<{ success: boolean; message: string }> {
    const url = `${this.baseUrl}/api/restore`;
    const formData = new FormData();
    formData.append('backup', file);

    const headers = new Headers();
    const token = localStorage.getItem('zb_token');
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: formData,
      credentials: 'same-origin',
    });
    if (!res.ok) {
      let errMsg = 'Restore failed';
      try {
        const json = await res.json();
        if (json.error) errMsg = json.error;
      } catch {}
      throw new Error(errMsg);
    }
    return res.json();
  }

  async updatePassword(oldPassword: string, newPassword: string) {
    return this.request('/api/settings/password', {
      method: 'PUT',
      body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
    });
  }

  // Preview / Apply / Verify
  async preview(action: string, data: any): Promise<PreviewResponse> {
    return this.request<PreviewResponse>('/api/preview', {
      method: 'POST',
      body: JSON.stringify({ action, ...data }),
    });
  }

  async apply(action: string, data: any): Promise<ApplyResponse> {
    return this.request<ApplyResponse>('/api/apply', {
      method: 'POST',
      body: JSON.stringify({ action, ...data }),
    });
  }

  async verify(action: string, data: any): Promise<VerifyResponse> {
    return this.request<VerifyResponse>('/api/verify', {
      method: 'POST',
      body: JSON.stringify({ action, ...data }),
    });
  }

  async clearLogs(): Promise<{ status: string }> {
    return this.request<{ status: string }>('/api/logs', { method: 'DELETE' });
  }

  // Benchmark & Sync Tester
  async createBenchmarkToken(iranAddr?: string, port?: number): Promise<{ link: string; token: string; iran_addr: string; port: number; expires_at: string }> {
    return this.request('/api/benchmark/token', {
      method: 'POST',
      body: JSON.stringify({ iran_addr: iranAddr, port }),
    });
  }

  async runBenchmark(req: { link?: string; target_host?: string; target_port?: number }): Promise<BenchmarkReport> {
    return this.request<BenchmarkReport>('/api/benchmark/run', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  async getLatestBenchmarkReport(): Promise<BenchmarkReport> {
    return this.request<BenchmarkReport>('/api/benchmark/latest');
  }
}

export const api = new ApiClient();
