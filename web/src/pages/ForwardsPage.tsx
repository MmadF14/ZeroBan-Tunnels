import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Forward, Tunnel, Proto, ForwardMode, PreviewResponse } from '../types';
import { ArrowLeftRight, Plus, Trash2, CheckCircle2, Eye, Shield } from 'lucide-react';

export const ForwardsPage: React.FC = () => {
  const { t } = useLanguage();
  const [forwards, setForwards] = useState<Forward[]>([]);
  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [tunnelId, setTunnelId] = useState<number>(0);
  const [publicPort, setPublicPort] = useState(8080);
  const [destPort, setDestPort] = useState(80);
  const [targetAddr, setTargetAddr] = useState('');
  const [targetPort, setTargetPort] = useState(0);
  const [proto, setProto] = useState<Proto>('tcp');
  const [mode, setMode] = useState<ForwardMode>('preserve-ip');
  const [preview, setPreview] = useState<PreviewResponse | null>(null);

  const loadData = async () => {
    try {
      const [fwds, tuns] = await Promise.all([
        api.listForwards(),
        api.listTunnels(),
      ]);
      setForwards(Array.isArray(fwds) ? fwds : []);
      setTunnels(Array.isArray(tuns) ? tuns : []);
      if (tuns.length > 0 && tunnelId === 0) {
        setTunnelId(tuns[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handlePreview = async () => {
    try {
      const res = await api.preview('create_forward', {
        forward: {
          tunnel_id: tunnelId,
          proto,
          public_port: publicPort,
          dest_port: destPort,
          target_addr: targetAddr.trim() || undefined,
          target_port: targetPort > 0 ? targetPort : undefined,
          mode,
          enabled: true,
        },
      });
      setPreview(res);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleApply = async () => {
    try {
      await api.apply('create_forward', {
        forward: {
          tunnel_id: tunnelId,
          proto,
          public_port: publicPort,
          dest_port: destPort,
          target_addr: targetAddr.trim() || undefined,
          target_port: targetPort > 0 ? targetPort : undefined,
          mode,
          enabled: true,
        },
      });
      setShowModal(false);
      setPreview(null);
      setTargetAddr('');
      setTargetPort(0);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('آیا از حذف این فوروارد پورت مطمئن هستید؟')) return;
    try {
      await api.deleteForward(id);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <ArrowLeftRight className="w-5 h-5 text-emerald-400" />
            <span>{t.forwards}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            هدایت ترافیک پورت‌های ورودی سرور ایران به مقاصد مورد نظر در سرور خارج با حفظ کامل IP واقعی کاربر.
          </p>
        </div>

        <button
          onClick={() => {
            setPreview(null);
            setShowModal(true);
          }}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold shadow-lg shadow-emerald-500/10 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>{t.addForward}</span>
        </button>
      </div>

      {/* Forwards Table */}
      <div className="glass-panel p-6 rounded-2xl">
        {forwards.length === 0 ? (
          <div className="text-center py-10 text-slate-400 text-sm">
            هیچ فورواردی ثبت نشده است. با زدن دکمه «افزودن فوروارد» پورت دلخواه خود را فوروارد کنید.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-dark-border text-slate-400">
                  <th className="pb-3 px-3">تانل مربوطه</th>
                  <th className="pb-3 px-3">{t.publicPort}</th>
                  <th className="pb-3 px-3">{t.destPort}</th>
                  <th className="pb-3 px-3">{t.protocol}</th>
                  <th className="pb-3 px-3">{t.mode}</th>
                  <th className="pb-3 px-3">{t.status}</th>
                  <th className="pb-3 px-3 text-left">{t.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-border/40 font-mono">
                {forwards.map((f) => {
                  const tun = tunnels.find((t) => t.id === f.tunnel_id);
                  return (
                    <tr key={f.id} className="hover:bg-dark-card/30 transition-colors">
                      <td className="py-3 px-3 font-sans font-medium text-slate-200">
                        {tun?.name || `تانل ${f.tunnel_id}`}
                      </td>
                      <td className="py-3 px-3 font-semibold text-emerald-400">
                        {f.public_port}
                      </td>
                      <td className="py-3 px-3 text-cyan-400">
                        {f.target_addr ? (
                          <div className="flex items-center gap-1.5 font-mono text-[11px]">
                            <span className="text-slate-400">{f.dest_port} ➔</span>
                            <span className="text-purple-400 bg-purple-500/10 px-1.5 py-0.5 rounded border border-purple-500/20">
                              {f.target_addr}:{f.target_port || f.dest_port}
                            </span>
                          </div>
                        ) : (
                          f.dest_port
                        )}
                      </td>
                      <td className="py-3 px-3 uppercase text-slate-400">
                        {f.proto}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-sans ${
                          f.mode === 'preserve-ip' 
                            ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20' 
                            : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        }`}>
                          {f.mode === 'preserve-ip' ? 'حفظ IP کاربر (Preserve-IP)' : 'SNAT'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-sans text-emerald-400">
                        فعال
                      </td>
                      <td className="py-3 px-3 text-left">
                        <button
                          onClick={() => handleDelete(f.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Forward Modal with Preview/Apply */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-lg glass-panel p-6 rounded-2xl space-y-4 border border-dark-border">
            <h3 className="text-base font-bold text-slate-100">{t.addForward}</h3>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">تانل</label>
                <select
                  value={tunnelId}
                  onChange={(e) => setTunnelId(Number(e.target.value))}
                  className="w-full bg-dark-surface border border-dark-border rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
                >
                  {tunnels.map((tun) => (
                    <option key={tun.id} value={tun.id}>
                      {tun.name} ({tun.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">{t.publicPort}</label>
                  <input
                    type="number"
                    value={publicPort}
                    onChange={(e) => setPublicPort(Number(e.target.value))}
                    className="w-full bg-dark-surface border border-dark-border rounded-xl px-3 py-2 text-xs font-mono text-slate-100 outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">{t.destPort}</label>
                  <input
                    type="number"
                    value={destPort}
                    onChange={(e) => setDestPort(Number(e.target.value))}
                    className="w-full bg-dark-surface border border-dark-border rounded-xl px-3 py-2 text-xs font-mono text-slate-100 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">{t.protocol}</label>
                  <select
                    value={proto}
                    onChange={(e) => setProto(e.target.value as Proto)}
                    className="w-full bg-dark-surface border border-dark-border rounded-xl px-3 py-2 text-xs text-slate-200 outline-none uppercase font-mono"
                  >
                    <option value="tcp">TCP</option>
                    <option value="udp">UDP</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">{t.mode}</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as ForwardMode)}
                    className="w-full bg-dark-surface border border-dark-border rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
                  >
                    <option value="preserve-ip">{t.preserveIp}</option>
                    <option value="snat">{t.snat}</option>
                  </select>
                </div>
              </div>

              {/* Multi-Hop Relay Chaining */}
              <div className="p-3 rounded-xl bg-purple-500/5 border border-purple-500/20 space-y-2">
                <label className="text-xs font-semibold text-purple-300 block">
                  رله زنجیره‌ای چند مقصدی (Multi-Hop Relay - اختیاری)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <input
                      type="text"
                      placeholder="IP مقصد نهایی (مثلاً 10.88.2.2)"
                      value={targetAddr}
                      onChange={(e) => setTargetAddr(e.target.value)}
                      className="w-full bg-dark-surface border border-dark-border rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100 outline-none placeholder:text-slate-500"
                    />
                  </div>
                  <div>
                    <input
                      type="number"
                      placeholder="پورت مقصد نهایی"
                      value={targetPort || ''}
                      onChange={(e) => setTargetPort(Number(e.target.value))}
                      className="w-full bg-dark-surface border border-dark-border rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100 outline-none placeholder:text-slate-500"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 leading-tight">
                  اگر این فیلد پر شود، سرور خارج این تانل به عنوان گره واسط (Relay) عمل کرده و ترافیک را به سرور بعدی هدایت می‌کند.
                </p>
              </div>
            </div>

            {/* Preview Section */}
            {preview && (
              <div className="p-3.5 rounded-xl bg-dark-surface border border-dark-border space-y-2 text-xs">
                <p className="font-semibold text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{preview.description}</span>
                </p>
                <div className="space-y-1 font-mono text-[11px] text-slate-300">
                  {preview.changes.map((c, i) => (
                    <div key={i}>• {c}</div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-dark-border">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white"
              >
                {t.cancel}
              </button>

              <div className="flex items-center gap-2">
                {!preview ? (
                  <button
                    type="button"
                    onClick={handlePreview}
                    className="px-4 py-2 rounded-xl bg-dark-card border border-dark-border text-emerald-400 hover:bg-dark-card/80 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{t.preview}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleApply}
                    className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold"
                  >
                    {t.apply}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
