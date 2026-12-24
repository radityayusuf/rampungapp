import React, { useCallback, useEffect, useState } from 'react';
import { CalendarRange, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { ApiError, api } from '../lib/api';
import type { ApiBudget } from '../lib/api';
import { Empty, Field, Modal, Pill } from './ui';
import { fmtDate, rupiah, todayISO } from '../lib/format';
import { Select } from './Select';
import { confirmDialog } from './Confirm';

const PERIODS: { key: string; label: string; start: () => string; end: () => string }[] = [
  {
    key: 'bulan',
    label: 'Bulan ini',
    start: () => todayISO().slice(0, 8) + '01',
    end: () => {
      const d = new Date();
      return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
    },
  },
  {
    key: 'tahun',
    label: 'Tahun ini',
    start: () => todayISO().slice(0, 4) + '-01-01',
    end: () => todayISO().slice(0, 4) + '-12-31',
  },
];

/** Anggaran periode: jumlah dana per rentang tanggal, opsional per proyek. */
export const BudgetSection: React.FC = () => {
  const { projects, can, mode, notify } = useApp();
  const canManage = can('keuangan.manage');
  const server = mode === 'server';
  const [rows, setRows] = useState<ApiBudget[]>([]);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<ApiBudget | null>(null);
  const [f, setF] = useState({ projectId: '', amount: '', periodStart: PERIODS[0].start(), periodEnd: PERIODS[0].end() });
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => notify('Gagal', e instanceof ApiError ? e.message : 'Terjadi kesalahan.');
  const load = useCallback(() => {
    if (!server) return;
    api.budgets().then((r) => setRows(r.budgets)).catch(() => undefined);
  }, [server]);
  useEffect(() => { load(); }, [load]);

  const nameOf = (id: string | null) => (id ? projects.find((p) => p.id === id)?.name ?? 'Proyek dihapus' : 'Seluruh workspace');

  const startNew = () => {
    setEdit(null);
    setF({ projectId: '', amount: '', periodStart: PERIODS[0].start(), periodEnd: PERIODS[0].end() });
    setOpen(true);
  };
  const startEdit = (b: ApiBudget) => {
    setEdit(b);
    setF({ projectId: b.projectId ?? '', amount: String(b.amount), periodStart: b.periodStart, periodEnd: b.periodEnd });
    setOpen(true);
  };
  const applyPeriod = (key: string) => {
    const p = PERIODS.find((x) => x.key === key);
    if (p) setF((prev) => ({ ...prev, periodStart: p.start(), periodEnd: p.end() }));
  };

  const save = async () => {
    const amount = Number(f.amount);
    if (!Number.isFinite(amount) || amount < 0) { notify('Gagal', 'Jumlah anggaran tidak valid.'); return; }
    if (!f.periodStart || !f.periodEnd || f.periodEnd < f.periodStart) { notify('Gagal', 'Periode anggaran tidak valid.'); return; }
    setBusy(true);
    const body = { projectId: f.projectId || null, amount, periodStart: f.periodStart, periodEnd: f.periodEnd };
    try {
      if (edit) await api.updateBudget(edit.id, body);
      else await api.createBudget(body);
      notify(edit ? 'Anggaran diperbarui' : 'Anggaran ditambahkan', undefined, 'success');
      setOpen(false);
      load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const total = rows.reduce((s, b) => s + b.amount, 0);

  return (
    <section className="card flex flex-col gap-3.5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="card-title">Anggaran periode</h2>
          <span className="text-[13px] text-arang-muted">Total {rupiah(total)} untuk {rows.length} periode</span>
        </div>
        {canManage && server && <button type="button" className="btn btn-outline btn-sm" onClick={startNew}><Plus size={14} />Tambah anggaran</button>}
      </div>

      {!server ? <Empty title="Butuh akun server" text="Anggaran periode tersedia setelah masuk dengan akun." /> : !rows.length ? (
        <span className="text-sm text-arang-muted">Belum ada anggaran periode{canManage ? '. Tambahkan anggaran bulanan atau tahunan.' : '.'}</span>
      ) : (
        <div className="flex flex-col">
          {rows.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center gap-3 border-t border-line-soft py-3 first:border-0 first:pt-0">
              <CalendarRange size={18} className="shrink-0 text-arang-muted" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-bold">{nameOf(b.projectId)}</span>
                <span className="text-xs text-arang-muted">{fmtDate(b.periodStart)} – {fmtDate(b.periodEnd)}</span>
              </div>
              <Pill bg="#E3F3F0" fg="#0B5F54" className="font-bold">{rupiah(b.amount)}</Pill>
              {canManage && <span className="flex gap-1">
                <button type="button" aria-label="Ubah anggaran" className="btn-icon" onClick={() => startEdit(b)}><Pencil size={14} /></button>
                <button type="button" aria-label="Hapus anggaran" className="btn-icon hover:text-danger" onClick={() => confirmDialog('Hapus anggaran periode ini?').then(async (ok) => { if (!ok) return; try { await api.deleteBudget(b.id); notify('Anggaran dihapus'); load(); } catch(e) { fail(e); } })}><Trash2 size={14} /></button>
              </span>}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={edit ? 'Ubah anggaran' : 'Tambah anggaran'}
        footer={<><button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>Batal</button><button type="button" className="btn btn-primary" disabled={busy || !f.amount} onClick={save}>Simpan</button></>}
      >
        <div className="flex flex-col gap-4">
          <Field label="Proyek" htmlFor="bg-proj" hint="Kosongkan untuk anggaran seluruh workspace.">
            <Select id="bg-proj" className="input" value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
              <option value="">Seluruh workspace</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Jumlah (Rp)" htmlFor="bg-amt">
            <input id="bg-amt" type="number" min={0} step="0.01" className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {PERIODS.map((p) => <button key={p.key} type="button" className="btn btn-ghost btn-sm" onClick={() => applyPeriod(p.key)}>{p.label}</button>)}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mulai" htmlFor="bg-start"><input id="bg-start" type="date" className="input" value={f.periodStart} onChange={(e) => setF({ ...f, periodStart: e.target.value })} /></Field>
            <Field label="Selesai" htmlFor="bg-end"><input id="bg-end" type="date" className="input" value={f.periodEnd} onChange={(e) => setF({ ...f, periodEnd: e.target.value })} /></Field>
          </div>
        </div>
      </Modal>
    </section>
  );
};
