import React, { useCallback, useEffect, useState } from 'react';
import { confirmDialog } from './Confirm';
import { ChevronDown, ChevronUp, Plus, Send, Trash2, Webhook } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { ApiError, api } from '../lib/api';
import type { ApiWebhook, ApiWebhookDelivery } from '../lib/api';
import { Field, Pill } from './ui';
import { fmtDateLong } from '../lib/format';

/** Kelola endpoint webhook milik workspace + lihat riwayat pengiriman uji. */
export const WebhookEndpoints: React.FC<{ server: boolean; canManage: boolean; canSend?: boolean }> = ({ server, canManage, canSend = canManage }) => {
  const { notify } = useApp();
  const [rows, setRows] = useState<ApiWebhook[]>([]);
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<ApiWebhookDelivery[]>([]);

  const fail = (e: unknown) => notify('Gagal', e instanceof ApiError ? e.message : 'Terjadi kesalahan.');
  const load = useCallback(() => {
    if (!server) return;
    api.webhooks().then((r) => setRows(r.endpoints)).catch(() => undefined);
  }, [server]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createWebhook({ url: url.trim(), secret: secret.trim() || undefined });
      setUrl('');
      setSecret('');
      notify('Webhook ditambahkan', 'Gunakan tombol Uji untuk memastikan endpoint menerima payload.', 'success');
      load();
    } catch (ex) { fail(ex); } finally { setBusy(false); }
  };

  const toggleHistory = async (id: string) => {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    setDeliveries([]);
    try { const r = await api.webhookDeliveries(id); setDeliveries(r.deliveries); } catch (ex) { fail(ex); }
  };

  const test = async (id: string) => {
    try {
      const r = await api.testWebhookEndpoint(id);
      notify('Webhook terkirim', `Endpoint membalas HTTP ${r.responseStatus}.`, 'success');
      if (openId === id) { const d = await api.webhookDeliveries(id); setDeliveries(d.deliveries); }
    } catch (ex) { fail(ex); }
  };

  return (
    <section className="card flex flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]" style={{ background: '#E6EFFA' }}><Webhook size={20} color="#1D5FA8" /></span>
        <div className="flex flex-col gap-1">
          <h2 className="card-title">Webhook endpoint</h2>
          <span className="text-[13px] text-arang-muted">Terima payload JSON ke URL publik saat menguji integrasi. URL lokal/privat ditolak demi keamanan. Secret dikirim sebagai header <code>X-Rampung-Signature</code>.</span>
        </div>
      </div>

      {!server ? <span className="text-sm text-arang-muted">Tersedia setelah masuk dengan akun.</span> : !canManage ? <span className="text-sm text-arang-muted">Peran Anda tidak memiliki izin mengelola webhook.</span> : (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[260px] flex-1"><Field label="URL webhook" htmlFor="whk-url"><input id="whk-url" required type="url" className="input input-sm h-11 font-mono text-xs" placeholder="https://contoh.com/rampung/webhook" value={url} onChange={(e) => setUrl(e.target.value)} /></Field></div>
          <div className="min-w-[180px] flex-1"><Field label="Secret (opsional)" htmlFor="whk-secret"><input id="whk-secret" className="input input-sm h-11 font-mono text-xs" placeholder="rahasia" value={secret} onChange={(e) => setSecret(e.target.value)} /></Field></div>
          <button type="submit" className="btn btn-primary h-11" disabled={busy || !url.trim()}><Plus size={15} />Tambah webhook</button>
        </form>
      )}

      {server && rows.length > 0 && (
        <div className="flex flex-col">
          {rows.map((w) => (
            <div key={w.id} className="flex flex-col border-t border-line-soft py-3 first:border-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1 break-all text-sm font-semibold">{w.url}</span>
                <Pill bg={w.isActive ? '#E3F3F0' : '#ECEEEA'} fg={w.isActive ? '#0B5F54' : '#3D4750'} className="font-bold">{w.isActive ? 'Aktif' : 'Nonaktif'}</Pill>
                {canManage && <span className="flex gap-1">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleHistory(w.id)}>{openId === w.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}Riwayat</button>
                  {canSend && <button type="button" className="btn btn-outline btn-sm" onClick={() => test(w.id)}><Send size={14} />Uji</button>}
                  <button type="button" aria-label="Aktif/nonaktifkan webhook" className="btn btn-ghost btn-sm" onClick={() => api.updateWebhook(w.id, { isActive: !w.isActive }).then(load).catch(fail)}>{w.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
                  <button type="button" aria-label="Hapus webhook" className="btn-icon hover:text-danger" onClick={() => confirmDialog('Hapus webhook ini? Riwayat pengirimannya ikut terhapus.').then(async (ok) => { if (!ok) return; try { await api.deleteWebhook(w.id); notify('Webhook dihapus'); load(); } catch(e) { fail(e); } })}><Trash2 size={14} /></button>
                </span>}
              </div>
              {openId === w.id && (
                <div className="mt-2 flex flex-col gap-1 rounded-lg bg-canvas p-3 text-xs">
                  {!deliveries.length ? <span className="text-arang-muted">Belum ada pengiriman.</span> : deliveries.map((d) => (
                    <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft py-1.5 first:border-0 first:pt-0">
                      <span className="text-arang-muted">{d.sentAt ? fmtDateLong(d.sentAt.slice(0, 10)) : '–'}</span>
                      <Pill bg={d.responseStatus && d.responseStatus >= 200 && d.responseStatus < 300 ? '#E3F3F0' : '#FDECEA'} fg={d.responseStatus && d.responseStatus >= 200 && d.responseStatus < 300 ? '#0B5F54' : '#B42318'} className="font-bold">{d.responseStatus ? `HTTP ${d.responseStatus}` : 'Gagal'}</Pill>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
