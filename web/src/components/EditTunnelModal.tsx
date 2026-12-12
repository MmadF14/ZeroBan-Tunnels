import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Forward, Method, Role, Tunnel } from '../types';
import { ModalShell, SwitchToggle } from './ui/VisualWidgets';
import { AlertCircle, Edit3, RefreshCw, ShieldCheck } from 'lucide-react';

interface EditTunnelModalProps {
  open: boolean;
  tunnel: Tunnel | null;
  forwards?: Forward[];
  isFa?: boolean;
  onClose: () => void;
  onSaved: (updated: Tunnel) => void;
}

export const EditTunnelModal: React.FC<EditTunnelModalProps> = ({
  open,
  tunnel,
  forwards,
  isFa = true,
  onClose,
  onSaved,
}) => {
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<Role>('iran');
  const [editMethod, setEditMethod] = useState<Method>('udp-aead');
  const [editRemoteIP, setEditRemoteIP] = useState('');
  const [editProfile, setEditProfile] = useState('reverse');
  const [editSubnet, setEditSubnet] = useState('10.88.1.0/30');
  const [editPort, setEditPort] = useState('55443');
  const [editMtu, setEditMtu] = useState('1420');
  const [editSni, setEditSni] = useState('');
  const [editDecoyAddr, setEditDecoyAddr] = useState('');
  const [editFecEnabled, setEditFecEnabled] = useState(true);
  const [editFecData, setEditFecData] = useState('10');
  const [editFecParity, setEditFecParity] = useState('3');
  const [editFecTimeoutMs, setEditFecTimeoutMs] = useState('10');
  const [editEntropyMode, setEditEntropyMode] = useState('gaming');
  const [editBackupMethod, setEditBackupMethod] = useState('');
  const [editForwardPorts, setEditForwardPorts] = useState('');
  const [editAutoRestartPreset, setEditAutoRestartPreset] = useState('0');
  const [editCustomRestartHours, setEditCustomRestartHours] = useState('10');
  const [editPortWarning, setEditPortWarning] = useState('');
  const [editEnabled, setEditEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [syncMsg, setSyncMsg] = useState('');

  const tunId = tunnel ? (tunnel.id || (tunnel as any).ID) : 0;
  const tunName = tunnel ? (tunnel.name || (tunnel as any).Name || `tun-${tunId}`) : '';

  useEffect(() => {
    if (!open || !tunnel) return;
    const t: any = tunnel;
    setEditName(t.name || t.Name || '');
    setEditRole((t.role || t.Role || 'iran') as Role);
    setEditMethod((t.method || t.Method || 'udp-aead') as Method);
    setEditRemoteIP(t.active_addr || t.ActiveAddr || t.iran_addr || t.IranAddr || '');
    setEditProfile(t.profile || t.Profile || 'reverse');
    setEditSubnet(t.subnet || t.Subnet || '10.88.1.0/30');
    setEditPort(String(t.port || t.Port || 55443));
    setEditMtu(String(t.mtu || t.MTU || 1420));
    setEditSni(t.sni || t.SNI || '');
    setEditDecoyAddr(t.decoy_addr || t.DecoyAddr || '');
    setEditFecEnabled(t.fec_enabled ?? true);
    setEditFecData(String(t.fec_data || 10));
    setEditFecParity(String(t.fec_parity || 3));
    setEditFecTimeoutMs(String(t.fec_timeout_ms || 10));
    setEditEntropyMode(t.entropy_mode || 'gaming');
    setEditBackupMethod(t.backup_method || t.BackupMethod || '');
    setEditEnabled(t.enabled ?? t.Enabled ?? true);
    setEditPortWarning('');
    setError('');
    setSyncMsg('');

    if (forwards && forwards.length > 0) {
      setEditForwardPorts(
        forwards
          .map((f) => (f.public_port === f.dest_port ? String(f.public_port) : `${f.public_port}:${f.dest_port}`))
          .join(', ')
      );
    } else {
      setEditForwardPorts('');
    }

    const ar = t.auto_restart || 0;
    if ([0, 30, 60, 120, 360, 600, 720, 1440].includes(ar)) {
      setEditAutoRestartPreset(String(ar));
      setEditCustomRestartHours('10');
    } else if (ar > 0) {
      setEditAutoRestartPreset('custom');
      setEditCustomRestartHours(String(Math.round(ar / 60) || 10));
    } else {
      setEditAutoRestartPreset('0');
      setEditCustomRestartHours('10');
    }
  }, [open, tunnel, forwards]);

  const handleCheckPort = async (pStr: string) => {
    const p = parseInt(pStr, 10);
    if (!p || p < 1 || p > 65535) {
      setEditPortWarning('');
      return;
    }
    try {
      const res = await api.checkPort(p, tunId);
      if (res && res.in_use) {
        setEditPortWarning(res.message || `هشدار: پورت ${p} ممکن است در سیستم یا تانل دیگری اشغال باشد.`);
      } else {
        setEditPortWarning('');
      }
    } catch {
      setEditPortWarning('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tunnel) return;
    setSaving(true);
    setError('');

    const restartMins =
      editAutoRestartPreset === 'custom'
        ? Math.round((parseFloat(editCustomRestartHours) || 0) * 60)
        : parseInt(editAutoRestartPreset, 10) || 0;

    try {
      const updated = await api.updateTunnel(tunId, {
        name: editName.trim(),
        role: editRole,
        method: editMethod,
        remote_ip: editRemoteIP.trim() || undefined,
        profile: editProfile.trim() || undefined,
        subnet: editSubnet.trim() || undefined,
        port: parseInt(editPort, 10) || tunnel.port,
        mtu: parseInt(editMtu, 10) || tunnel.mtu,
        sni: editSni.trim(),
        decoy_addr: editDecoyAddr.trim(),
        backup_method: (editBackupMethod as Method) || undefined,
        enabled: editEnabled,
        auto_restart: restartMins,
        forward_ports: editForwardPorts.trim() || undefined,
        fec_enabled: editMethod === 'rudp-fec' || editMethod === 'kcp-fec' ? editFecEnabled : undefined,
        fec_data: editMethod === 'rudp-fec' || editMethod === 'kcp-fec' ? parseInt(editFecData, 10) || 10 : undefined,
        fec_parity: editMethod === 'rudp-fec' || editMethod === 'kcp-fec' ? parseInt(editFecParity, 10) || 3 : undefined,
        fec_timeout_ms: editMethod === 'rudp-fec' || editMethod === 'kcp-fec' ? parseInt(editFecTimeoutMs, 10) || 10 : undefined,
        entropy_mode: editMethod === 'rudp-fec' || editMethod === 'kcp-fec' ? editEntropyMode : undefined,
      } as any);
      onSaved(updated);
      onClose();
    } catch (err: any) {
      setError(err?.message || (isFa ? 'خطا در ذخیره تغییرات تانل' : 'Failed to update tunnel'));
    } finally {
      setSaving(false);
    }
  };

  const handleSafeSyncPeer = async () => {
    if (!tunnel) return;
    setSyncing(true);
    setError('');
    setSyncMsg('');
    try {
      const res = await api.syncTunnelConfig(tunId, {
        method: editMethod,
        port: parseInt(editPort, 10) || tunnel.port,
        mtu: parseInt(editMtu, 10) || tunnel.mtu,
        sni: editSni.trim() || undefined,
        profile: editProfile.trim() || undefined,
        rollback_sec: 25,
      });
      setSyncMsg(res.message || (res.synced ? 'همگام‌سازی امن با موفقیت تایید شد.' : 'در انتظار بازگشت خودکار (Rollback)...'));
    } catch (err: any) {
      setError(err?.message || (isFa ? 'خطا در همگام‌سازی با سرور مقابل' : 'Peer config sync failed'));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={isFa ? `ویرایش تانل ${tunName}` : `Edit Tunnel ${tunName}`}
      subtitle={isFa ? 'اعمال تغییرات مستقیم روی پایگاه داده و سرویس تانل' : 'Update tunnel configuration in store and restart service'}
      icon={<Edit3 className="w-5 h-5" />}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">نام تانل</label>
            <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="zb-input font-mono" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">نقش سرور</label>
            <select value={editRole} onChange={(e) => setEditRole(e.target.value as Role)} className="zb-input">
              <option value="iran">سرور ایران (مبدا کاربران)</option>
              <option value="kharej">سرور خارج (مقصد اینترنت آزاد)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">آدرس سرور مقابل (IPv4 / IPv6)</label>
            <input type="text" dir="ltr" placeholder="198.51.100.10 or 2001:db8::1" value={editRemoteIP} onChange={(e) => setEditRemoteIP(e.target.value)} className="zb-input font-mono" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">حالت اتصال</label>
            <select value={editProfile} onChange={(e) => setEditProfile(e.target.value)} className="zb-input">
              <option value="reverse">معکوس (REVERSE)</option>
              <option value="direct">مستقیم (DIRECT)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پروتکل حامل</label>
            <select value={editMethod} onChange={(e) => setEditMethod(e.target.value as Method)} className="zb-input font-mono">
              <optgroup label="Anti-DPI & Encrypted">
                <option value="rathole-noise">rathole-noise</option>
                <option value="rathole-tcp">rathole-tcp</option>
                <option value="rathole-tls">rathole-tls</option>
                <option value="tls-rev">tls-rev</option>
                <option value="backhaul">backhaul</option>
                <option value="nginx-ws-decoy">nginx-ws-decoy</option>
                <option value="ws-cdn">ws-cdn</option>
                <option value="ss-aead">ss-aead</option>
                <option value="udp-aead">udp-aead</option>
                <option value="rudp-fec">rudp-fec</option>
                <option value="kcp-fec">kcp-fec</option>
                <option value="packet">packet</option>
                <option value="backpack">backpack</option>
              </optgroup>
              <optgroup label="Kernel L3 & L2">
                <option value="amneziawg">amneziawg</option>
                <option value="wireguard">wireguard</option>
                <option value="6to4">6to4</option>
                <option value="6to4-gre">6to4-gre</option>
                <option value="sit">sit</option>
                <option value="ipip">ipip</option>
                <option value="gre">gre</option>
                <option value="xfrm-ipsec">xfrm-ipsec</option>
                <option value="vxlan">vxlan</option>
                <option value="eoip">eoip</option>
              </optgroup>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پورت ارتباطی</label>
            <input
              type="number"
              required
              value={editPort}
              onChange={(e) => {
                setEditPort(e.target.value);
                if (editPortWarning) setEditPortWarning('');
              }}
              onBlur={() => handleCheckPort(editPort)}
              className={`zb-input font-mono ${editPortWarning ? '!border-amber-500' : ''}`}
            />
            {editPortWarning && (
              <div className="mt-1 text-[11px] text-amber-500 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{editPortWarning}</span>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">ساب‌نت تانل</label>
            <input type="text" dir="ltr" value={editSubnet} onChange={(e) => setEditSubnet(e.target.value)} className="zb-input font-mono" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">سایز بسته (MTU)</label>
            <input type="number" value={editMtu} onChange={(e) => setEditMtu(e.target.value)} className="zb-input font-mono" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            پورت‌های فوروارد شده (مثال: 443, 8080 یا 80:8080)
          </label>
          <input type="text" dir="ltr" value={editForwardPorts} onChange={(e) => setEditForwardPorts(e.target.value)} className="zb-input font-mono" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پروتکل Failover / Auto-Pilot</label>
            <select value={editBackupMethod} onChange={(e) => setEditBackupMethod(e.target.value)} className="zb-input font-mono">
              <option value="">غیرفعال</option>
              <option value="rathole-noise">rathole-noise</option>
              <option value="rathole-tcp">rathole-tcp</option>
              <option value="backhaul">backhaul</option>
              <option value="nginx-ws-decoy">nginx-ws-decoy</option>
              <option value="udp-aead">udp-aead</option>
              <option value="tls-rev">tls-rev</option>
              <option value="ws-cdn">ws-cdn</option>
              <option value="amneziawg">amneziawg</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">ری‌استارت خودکار</label>
            <select value={editAutoRestartPreset} onChange={(e) => setEditAutoRestartPreset(e.target.value)} className="zb-input">
              <option value="0">غیرفعال</option>
              <option value="30">هر ۳۰ دقیقه</option>
              <option value="60">هر ۱ ساعت</option>
              <option value="120">هر ۲ ساعت</option>
              <option value="360">هر ۶ ساعت</option>
              <option value="600">هر ۱۰ ساعت</option>
              <option value="720">هر ۱۲ ساعت</option>
              <option value="1440">هر ۲۴ ساعت</option>
              <option value="custom">دلخواه...</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200 dark:border-slate-800">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200">فعال بودن سرویس تانل</span>
          <SwitchToggle checked={editEnabled} onChange={setEditEnabled} />
        </div>

        {syncMsg && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-xs flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{syncMsg}</span>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={syncing || saving}
            onClick={handleSafeSyncPeer}
            className="zb-btn-secondary text-xs inline-flex items-center gap-1.5"
            title={isFa ? 'ارسال امن تغییرات به سرور مقابل با Rollback خودکار' : 'Safely push changes to peer with auto-rollback'}
          >
            <ShieldCheck className={`w-3.5 h-3.5 text-emerald-500 ${syncing ? 'animate-pulse' : ''}`} />
            <span>{isFa ? 'همگام‌سازی امن با سرور مقابل' : 'Safe Sync Peer'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="zb-btn-secondary">
              انصراف
            </button>
            <button type="submit" disabled={saving} className="zb-btn-primary px-6">
              {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>ذخیره تغییرات</span>
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
};
