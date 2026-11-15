import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Role, Method } from '../types';
import {
  X,
  ChevronDown,
  ChevronRight,
  Activity,
  Copy,
  Check,
  Terminal,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Shield,
  Radio,
  Server
} from 'lucide-react';

interface NewTunnelWizardProps {
  onComplete: () => void;
  onCancel: () => void;
}

export const NewTunnelWizard: React.FC<NewTunnelWizardProps> = ({ onComplete, onCancel }) => {
  const { dir } = useLanguage();

  // Primary form fields matching C-Tunnel
  const [role, setRole] = useState<Role>('iran');
  const [tunnelMode, setTunnelMode] = useState<'direct' | 'reverse'>('direct');
  const [method, setMethod] = useState<Method>('udp-aead');
  const [remoteIP, setRemoteIP] = useState('');
  const [backupMethod, setBackupMethod] = useState<string>('');
  const [forwardPorts, setForwardPorts] = useState('');

  // Advanced fields (all optional, auto-populated by backend)
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [name, setName] = useState('');
  const [thisServerIP, setThisServerIP] = useState('');
  const [subnet, setSubnet] = useState('');
  const [port, setPort] = useState('');
  const [secret, setSecret] = useState('');
  const [iranTunnelIP, setIranTunnelIP] = useState('');
  const [kharejTunnelIP, setKharejTunnelIP] = useState('');
  const [mtu, setMtu] = useState('');
  const [sni, setSni] = useState('');

  // Connection testing state
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    latency?: number;
    error?: string;
  } | null>(null);

  // Submit and success states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdTunnel, setCreatedTunnel] = useState<any | null>(null);
  const [pairingLink, setPairingLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Test TCP connection to remote IP
  const handleTestConnection = async () => {
    if (!remoteIP.trim()) {
      setTestResult({
        success: false,
        error: 'لطفاً ابتدا آی‌پی سرور مقابل را وارد کنید',
      });
      return;
    }

    setTestingConn(true);
    setTestResult(null);
    try {
      // Determine test target (append port if specified)
      const target = port.trim() ? `${remoteIP.trim()}:${port.trim()}` : remoteIP.trim();
      const res = await api.checkTCP(target);
      const latencyMs = res.latency ? Math.max(1, Math.round(res.latency / 1000000)) : 25;

      if (res.success) {
        setTestResult({
          success: true,
          latency: latencyMs,
        });
      } else {
        setTestResult({
          success: false,
          error: res.error || 'عدم پاسخگویی درگاه (تایم‌اوت)',
        });
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        error: err.message || 'خطا در برقراری تست اتصال',
      });
    } finally {
      setTestingConn(false);
    }
  };

  // Submit and create tunnel
  const handleCreateAndStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const payload: any = {
        role,
        method,
        remote_ip: remoteIP.trim(),
        forward_ports: forwardPorts.trim(),
        backup_method: backupMethod || undefined,
        enabled: true,
      };

      if (name.trim()) payload.name = name.trim();
      if (thisServerIP.trim()) payload.iran_addr = thisServerIP.trim();
      if (port.trim()) payload.port = parseInt(port.trim(), 10);
      if (subnet.trim()) payload.subnet = subnet.trim();
      if (mtu.trim()) payload.mtu = parseInt(mtu.trim(), 10);
      if (sni.trim()) payload.sni = sni.trim();
      if (secret.trim()) payload.secret = secret.trim();

      const tun: any = await api.createTunnel(payload);

      let link = tun.link || '';
      if (!link) {
        try {
          const linkRes = await api.getPairLink(tun.id);
          link = linkRes.link;
        } catch {
          // Ignore if kharej or not available
        }
      }

      setCreatedTunnel(tun);
      setPairingLink(link);
    } catch (err: any) {
      setError(err.message || 'خطا در ایجاد تانل');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string, type: 'link' | 'cmd') => {
    navigator.clipboard.writeText(text);
    if (type === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    }
  };

  // -------------------------------------------------------------
  // Success View (after tunnel is created)
  // -------------------------------------------------------------
  if (createdTunnel) {
    const cliCmd = pairingLink ? `zeroban pair "${pairingLink}"` : `zeroban start ${createdTunnel.name}`;

    return (
      <div className="max-w-2xl mx-auto">
        <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-100">تانل با موفقیت ایجاد و فعال شد!</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  پیکربندی این سرور با موفقیت ثبت شد. اکنون سرور مقابل را متصل کنید.
                </p>
              </div>
            </div>
            <button
              onClick={onComplete}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Quick specs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-900/60 p-4 rounded-xl border border-slate-800">
            <div>
              <span className="text-slate-400 block mb-0.5">نام تانل:</span>
              <span className="font-mono font-bold text-slate-200">{createdTunnel.name}</span>
            </div>
            <div>
              <span className="text-slate-400 block mb-0.5">پروتکل:</span>
              <span className="font-mono font-bold text-emerald-400">{createdTunnel.method}</span>
            </div>
            <div>
              <span className="text-slate-400 block mb-0.5">پورت:</span>
              <span className="font-mono text-slate-200">{createdTunnel.port}</span>
            </div>
            <div>
              <span className="text-slate-400 block mb-0.5">ساب‌نت:</span>
              <span className="font-mono text-slate-200">{createdTunnel.subnet}</span>
            </div>
          </div>

          {/* Pairing link box */}
          {pairingLink && (
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                <span>لینک اتصال برای سرور دیگر (Setup Link):</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  readOnly
                  value={pairingLink}
                  className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-emerald-300 pr-24 select-all focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard(pairingLink, 'link')}
                  className="absolute left-2 rtl:left-2 rtl:right-auto top-1/2 -translate-y-1/2 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors shadow"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'کپی شد' : 'کپی لینک'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Linux CLI Command Box */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-400" />
              <span>دستور راه‌اندازی در سرور دیگر (یک خط ترمینال):</span>
            </label>
            <div className="relative">
              <div className="w-full bg-black/60 border border-slate-700/80 rounded-xl px-3.5 py-3 text-xs font-mono text-slate-200 pr-28 select-all overflow-x-auto whitespace-pre">
                {cliCmd}
              </div>
              <button
                type="button"
                onClick={() => copyToClipboard(cliCmd, 'cmd')}
                className="absolute left-2 rtl:left-2 rtl:right-auto top-1/2 -translate-y-1/2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors border border-slate-600"
              >
                {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCmd ? 'کپی شد' : 'کپی دستور'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              کافیست دستور بالا را در خط فرمان سرور مقابل وارد کرده و اجرا نمایید تا تانل دوطرفه فوراً وصل شود.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-800 flex justify-end gap-3">
            <button
              onClick={onComplete}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition-colors shadow-lg shadow-emerald-900/30"
            >
              مشاهده لیست تانل‌ها
            </button>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // Main Modal Form matching C-Tunnel
  // -------------------------------------------------------------
  return (
    <div className="max-w-2xl mx-auto">
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <span>New tunnel</span>
              <span className="text-sm font-normal text-slate-400">(تانل جدید)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              This builds this server's end. The setup link at the end builds the other one.
            </p>
          </div>
          <button
            onClick={onCancel}
            type="button"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleCreateAndStart} className="p-6 space-y-5">
          {/* Row 1: This server is & Tunnel mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                This server is
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
              >
                <option value="iran">Iran — users connect here</option>
                <option value="kharej">Kharej — exits to the internet</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Tunnel mode
              </label>
              <select
                value={tunnelMode}
                onChange={(e) => setTunnelMode(e.target.value as any)}
                className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
              >
                <option value="direct">DIRECT</option>
                <option value="reverse">REVERSE — kharej dials in</option>
              </select>
            </div>
          </div>

          {/* Row 2: Method & Remote server IP */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Method
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as Method)}
                className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors font-mono"
              >
                <optgroup label="Anti-DPI / Reverse Carriers">
                  <option value="udp-aead">udp-aead — UDP AEAD (ChaCha20-Poly1305, anti-DPI)</option>
                  <option value="tls-rev">tls-rev — TLS Reverse (TLS 1.3 / Camouflage)</option>
                  <option value="ws-cdn">ws-cdn — WebSocket CDN (Cloudflare CDN / Worker)</option>
                  <option value="ss-aead">ss-aead — Shadowsocks 2022 / AEAD carrier</option>
                  <option value="rathole">rathole — Rathole reverse multiplexer</option>
                </optgroup>
                <optgroup label="L3-Direct & Other Protocols">
                  <option value="wireguard">wireguard — WireGuard (kernel, ChaCha20-Poly1305)</option>
                  <option value="6to4">6to4 — 6to4 (SIT carrier + IPIP6 inside)</option>
                  <option value="6to4-gre">6to4-gre — 6to4-GRE (SIT carrier + IP6GRE inside)</option>
                  <option value="sit">sit — SIT (IPv6-in-IPv4, proto 41, IPv6 inside only)</option>
                  <option value="ipip">ipip — IPIP (IPv4-in-IPv4, proto 4)</option>
                  <option value="gre">gre — GRE (proto 47)</option>
                  <option value="fou-gre">fou-gre — FOU-GRE (GRE inside UDP)</option>
                  <option value="gue-ipip">gue-ipip — GUE-IPIP (IPIP inside GUE/UDP)</option>
                </optgroup>
                <optgroup label="L2-Direct">
                  <option value="eoip">eoip — EoIP (MikroTik-compatible, raw GRE)</option>
                  <option value="gretap">gretap — GRETAP (Ethernet over GRE)</option>
                  <option value="vxlan">vxlan — VXLAN (Ethernet over UDP)</option>
                </optgroup>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Remote server IP
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  placeholder="203.0.113.10"
                  value={remoteIP}
                  onChange={(e) => {
                    setRemoteIP(e.target.value);
                    if (testResult) setTestResult(null);
                  }}
                  className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 font-mono pr-20 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testingConn}
                  className="absolute left-1.5 rtl:left-1.5 rtl:right-auto px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition-colors border border-slate-700 flex items-center gap-1 disabled:opacity-50"
                  title="تست اتصال به سرور مقابل"
                >
                  {testingConn ? (
                    <RefreshCw className="w-3 h-3 animate-spin text-emerald-400" />
                  ) : (
                    <Activity className="w-3 h-3 text-cyan-400" />
                  )}
                  <span>{testingConn ? 'در حال تست...' : 'تست اتصال'}</span>
                </button>
              </div>

              {/* Inline Connection Test Status */}
              {testResult && (
                <div
                  className={`mt-1.5 text-[11px] px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${
                    testResult.success
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                  }`}
                >
                  {testResult.success ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" />
                      <span>اتصال برقرار است ({testResult.latency}ms)</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3 h-3" />
                      <span>{testResult.error}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Backup method (failover) */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Backup method (failover)
            </label>
            <select
              value={backupMethod}
              onChange={(e) => setBackupMethod(e.target.value)}
              className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors font-mono"
            >
              <option value="">None</option>
              <option value="tls-rev">tls-rev — TLS Reverse (TLS 1.3 Reality)</option>
              <option value="udp-aead">udp-aead — UDP AEAD (ChaCha20-Poly1305)</option>
              <option value="ws-cdn">ws-cdn — WebSocket CDN (Cloudflare)</option>
              <option value="ss-aead">ss-aead — Shadowsocks 2022</option>
              <option value="rathole">rathole — Rathole Multiplexer</option>
            </select>
            <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
              If the method stops carrying traffic, both servers switch to this one within about a minute and try the first again every hour. Set it on both servers, or create the other end from the setup link.
            </p>
          </div>

          {/* Row 4: Forward ports to the kharej server */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Forward ports to the kharej server
            </label>
            <input
              type="text"
              placeholder="443, 8080, 2053=8443"
              value={forwardPorts}
              onChange={(e) => setForwardPorts(e.target.value)}
              className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              listen=target. Leave empty to forward nothing.
            </p>
          </div>

          {/* Row 5: Collapsible Advanced accordion */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setAdvancedOpen(!advancedOpen)}
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors focus:outline-none"
            >
              {advancedOpen ? (
                <ChevronDown className="w-4 h-4 text-emerald-400" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 rtl:rotate-180" />
              )}
              <span>Advanced — empty fields are set automatically</span>
            </button>

            {advancedOpen && (
              <div className="mt-3.5 p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Name (max 10)
                    </label>
                    <input
                      type="text"
                      placeholder="ir-<port>"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      This server IP
                    </label>
                    <input
                      type="text"
                      placeholder="auto-detect"
                      value={thisServerIP}
                      onChange={(e) => setThisServerIP(e.target.value)}
                      className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Subnet index (10.88.N.0/30)
                    </label>
                    <input
                      type="text"
                      placeholder="next free"
                      value={subnet}
                      onChange={(e) => setSubnet(e.target.value)}
                      className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Port (UDP or Reverse TCP)
                    </label>
                    <input
                      type="text"
                      placeholder="55443"
                      value={port}
                      onChange={(e) => setPort(e.target.value)}
                      className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Secret token (same on both servers)
                  </label>
                  <input
                    type="text"
                    placeholder="empty = random; required on kharej without a link"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    64 hex characters, or any phrase of 8+ characters.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Iran local tunnel IPv4
                    </label>
                    <input
                      type="text"
                      placeholder="10.88.x.1"
                      value={iranTunnelIP}
                      onChange={(e) => setIranTunnelIP(e.target.value)}
                      className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Kharej local tunnel IPv4
                    </label>
                    <input
                      type="text"
                      placeholder="10.88.x.2"
                      value={kharejTunnelIP}
                      onChange={(e) => setKharejTunnelIP(e.target.value)}
                      className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      MTU
                    </label>
                    <input
                      type="text"
                      placeholder="1420"
                      value={mtu}
                      onChange={(e) => setMtu(e.target.value)}
                      className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      SNI (Camouflage domain)
                    </label>
                    <input
                      type="text"
                      placeholder="speedtest.net"
                      value={sni}
                      onChange={(e) => setSni(e.target.value)}
                      className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Error Message */}
          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer Buttons matching C-Tunnel */}
          <div className="pt-3 border-t border-slate-800/80 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-xl border border-slate-700 hover:bg-slate-800/60 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-6 py-2.5 text-xs font-semibold text-white bg-black hover:bg-slate-900 border border-slate-700 rounded-xl shadow-lg transition-all flex items-center gap-2 disabled:opacity-50"
            >
              {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>Create and start</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
