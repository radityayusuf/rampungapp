import React, { useCallback, useEffect, useState } from 'react';
import { LayoutTemplate, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { Empty, Field, Modal, PageHeader, Pill } from '../components/ui';
import { PRIORITY } from '../lib/meta';
import { ApiError, api } from '../lib/api';
import type { ApiProjectTemplate } from '../lib/api';
import type { Priority } from '../types';
import { Select } from '../components/Select';

import { confirmDialog } from '../components/Confirm';
interface DraftTask { title: string; label: string; priority: Priority; startDay: string; endDay: string; subtasks: string; milestone: boolean }
const emptyTask = (): DraftTask => ({ title: '', label: 'Manajemen', priority: 'medium', startDay: '0', endDay: '1', subtasks: '', milestone: false });
const toDraft = (t: ApiProjectTemplate): DraftTask[] => t.tasks.map((x) => ({
  title: x.title, label: x.label, priority: (x.priority as Priority) ?? 'medium',
  startDay: String(x.startDay), endDay: String(x.endDay), subtasks: x.subtasks.join(', '), milestone: x.milestone,
}));

/** Template proyek workspace: daftar tugas yang dipakai saat membuat proyek baru. */
export const TemplatesPage: React.FC = () => {
  const { me, mode, notify } = useApp();
  const server = mode === 'server';
  const canManage = me.role === 'owner' || me.role === 'admin' || me.role === 'superadmin';

  const [rows, setRows] = useState<ApiProjectTemplate[]>([]);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<ApiProjectTemplate | null>(null);
  const [name, setName] = useState('');
  const [tasks, setTasks] = useState<DraftTask[]>([emptyTask()]);
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => notify('Gagal', e instanceof ApiError ? e.message : 'Terjadi kesalahan.');
  const load = useCallback(() => {
    if (!server) return;
    api.projectTemplates().then((r) => setRows(r.templates)).catch(() => undefined);
  }, [server]);
  useEffect(() => { load(); }, [load]);

  const startNew = async () => { setEdit(null); setName(''); setTasks([emptyTask()]); setOpen(true); };
  const startEdit = (t: ApiProjectTemplate) => { setEdit(t); setName(t.name); setTasks(toDraft(t)); setOpen(true); };
  const setTask = (i: number, p: Partial<DraftTask>) => setTasks(tasks.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const save = async () => {
    const clean = tasks
      .filter((t) => t.title.trim())
      .map((t) => ({
        title: t.title.trim(), label: '', priority: t.priority,
        startDay: Math.max(0, Number(t.startDay) || 0), endDay: Math.max(Number(t.startDay) || 0, Number(t.endDay) || 0),
        subtasks: t.subtasks.split(',').map((s) => s.trim()).filter(Boolean), milestone: t.milestone,
      }));
    if (!name.trim()) { notify('Gagal', 'Nama template wajib diisi.'); return; }
    if (!clean.length) { notify('Gagal', 'Isi minimal satu tugas.'); return; }
    setBusy(true);
    try {
      if (edit) await api.updateProjectTemplate(edit.id, { name: name.trim(), tasks: clean });
      else await api.createProjectTemplate({ name: name.trim(), tasks: clean });
      notify(edit ? 'Template diperbarui' : 'Template dibuat', name.trim(), 'success');
      setOpen(false);
      load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
      <PageHeader eyebrow="Workspace" title="Template proyek">
        {canManage && server && <button type="button" className="btn btn-primary" onClick={startNew}><Plus size={16} />Template baru</button>}
      </PageHeader>

      <section className="card flex flex-col p-5">
        <div className="mb-2 flex flex-col gap-0.5">
          <h2 className="card-title">Template workspace</h2>
          <span className="text-[13px] text-arang-muted">Template muncul di pilihan saat membuat proyek baru dan mengisi tugas awal secara otomatis.</span>
        </div>
        {!server ? <Empty title="Butuh akun server" text="Template proyek tersedia setelah masuk dengan akun." /> : !rows.length ? (
          <Empty title="Belum ada template" text={canManage ? 'Buat template agar proyek baru langsung punya daftar tugas.' : 'Template belum dibuat oleh pemilik/admin.'} />
        ) : (
          <div className="flex flex-col">
            {rows.map((t) => (
              <div key={t.id} className="flex flex-wrap items-start gap-3 border-t border-line-soft py-3 first:border-0 first:pt-0">
                <LayoutTemplate size={18} className="mt-0.5 shrink-0 text-arang-muted" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-sm font-bold">{t.name}</span>
                  <span className="text-xs text-arang-muted">{t.tasks.length} tugas · {t.tasks.slice(0, 3).map((x) => x.title).join(', ')}{t.tasks.length > 3 ? ', …' : ''}</span>
                </div>
                <Pill bg="#ECEEEA" fg="#3D4750" className="font-bold">{t.tasks.length} tugas</Pill>
                {canManage && <span className="flex gap-1">
                  <button type="button" aria-label={`Ubah template ${t.name}`} className="btn-icon" onClick={async () => startEdit(t)}><Pencil size={14} /></button>
                  <button type="button" aria-label={`Hapus template ${t.name}`} className="btn-icon hover:text-danger" onClick={async () => await confirmDialog(`Hapus template "${t.name}"?`) && api.deleteProjectTemplate(t.id).then(() => { notify('Template dihapus'); load(); }).catch(fail)}><Trash2 size={14} /></button>
                </span>}
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={edit ? 'Ubah template' : 'Template baru'}
        wide
        footer={<><button type="button" className="btn btn-outline" onClick={async () => setOpen(false)}>Batal</button><button type="button" className="btn btn-primary" disabled={busy || !name.trim()} onClick={save}>Simpan</button></>}
      >
        <div className="flex flex-col gap-4">
          <Field label="Nama template" htmlFor="tp-name"><input id="tp-name" className="input" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-arang-body">Daftar tugas</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={async () => setTasks([...tasks, emptyTask()])}><Plus size={14} />Tugas</button>
            </div>
            {tasks.map((t, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-xl border border-line p-3">
                <div className="flex items-center gap-2">
                  <input aria-label={`Judul tugas ${i + 1}`} className="input input-sm flex-1" placeholder="Judul tugas" value={t.title} onChange={(e) => setTask(i, { title: e.target.value })} />
                  <button type="button" aria-label={`Hapus tugas ${i + 1}`} className="btn-icon" disabled={tasks.length === 1} onClick={async () => setTasks(tasks.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  <Field label="Prioritas" htmlFor={`tp-pr-${i}`}><Select id={`tp-pr-${i}`} className="input input-sm" value={t.priority} onChange={(e) => setTask(i, { priority: e.target.value as Priority })}>{(Object.keys(PRIORITY) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}</Select></Field>
                  <Field label="Mulai (hari)" htmlFor={`tp-sd-${i}`}><input id={`tp-sd-${i}`} type="number" min={0} className="input input-sm" value={t.startDay} onChange={(e) => setTask(i, { startDay: e.target.value })} /></Field>
                  <Field label="Selesai (hari)" htmlFor={`tp-ed-${i}`}><input id={`tp-ed-${i}`} type="number" min={0} className="input input-sm" value={t.endDay} onChange={(e) => setTask(i, { endDay: e.target.value })} /></Field>
                </div>
                <Field label="Subtask (pisahkan dengan koma)" htmlFor={`tp-st-${i}`}><input id={`tp-st-${i}`} className="input input-sm" placeholder="Contoh: Riset, Desain, Review" value={t.subtasks} onChange={(e) => setTask(i, { subtasks: e.target.value })} /></Field>
                <label className="flex items-center gap-2 text-[13px] text-arang-body"><input type="checkbox" checked={t.milestone} onChange={(e) => setTask(i, { milestone: e.target.checked })} />Tandai sebagai milestone</label>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
};
