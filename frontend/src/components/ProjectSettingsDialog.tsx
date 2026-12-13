import React, { useMemo, useState } from 'react';
import { AlertTriangle, Hash, Lock, Trash2, UserPlus, X } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { isValidProjectKey, projectKey, rupiah } from '../lib/format';
import { Avatar, Modal } from './ui';

const NAME_MAX = 120;

/** Satu bagian berjudul di dalam dialog, dengan keterangan di kiri dan isian di kanan (desktop). */
const Section: React.FC<{ title: string; desc: string; children: React.ReactNode }> = ({ title, desc, children }) => (
  <section className="grid gap-4 border-t border-line-soft pt-5 first:border-t-0 first:pt-0 md:grid-cols-[200px_1fr] md:gap-6">
    <div className="flex flex-col gap-1">
      <h3 className="m-0 text-[14px] font-bold text-arang">{title}</h3>
      <p className="m-0 text-[12.5px] leading-relaxed text-arang-muted">{desc}</p>
    </div>
    <div className="flex min-w-0 flex-col gap-4">{children}</div>
  </section>
);

const Label: React.FC<{ htmlFor: string; children: React.ReactNode; aside?: React.ReactNode }> = ({ htmlFor, children, aside }) => (
  <div className="flex items-baseline justify-between gap-2">
    <label htmlFor={htmlFor} className="field-label">{children}</label>
    {aside}
  </div>
);

/**
 * Pengaturan proyek: nama, kunci tiket, deskripsi, ruang, klien, jadwal, dan anggaran,
 * dengan pratinjau langsung. Pemilik/admin juga melihat zona berbahaya (hapus proyek).
 */
export const ProjectSettingsDialog: React.FC<{ projectId: string; onClose: () => void; onDelete: () => void }> = ({ projectId, onClose, onDelete }) => {
  const { projects, spaces, clients, tasks, users, me, canManage, updateProject, notify } = useApp();
  const p = projects.find((x) => x.id === projectId);
  const currentKey = p ? projectKey(p) : '';
  const initial = useMemo(() => p && ({
    name: p.name,
    key: currentKey,
    description: p.description ?? '',
    spaceId: p.spaceId,
    clientId: p.clientId ?? '',
    startDate: p.startDate ?? '',
    dueDate: p.dueDate ?? '',
    budget: p.budget ? String(p.budget / 1_000_000) : '',
    memberIds: [...p.memberIds],
  }), [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState(initial);
  if (!p || !f || !initial) return null;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });

  const name = f.name.trim();
  const key = f.key.trim().toUpperCase();
  const taken = projects.some((x) => x.id !== p.id && projectKey(x) === key);
  const ownTasks = tasks.filter((t) => t.projectId === p.id).length;
  const keyChanged = key !== currentKey;
  // Anggota proyek diatur pemilik/admin workspace atau pembuat proyek (sama dengan aturan server).
  const canManageMembers = canManage || p.ownerId === me.id;
  const inProject = f.memberIds.map((id) => users.find((u) => u.id === id)).filter((u): u is NonNullable<typeof u> => !!u);
  const candidates = users.filter((u) => !f.memberIds.includes(u.id));
  const dirty = JSON.stringify({ ...f, name, key }) !== JSON.stringify(initial);
  const problem =
    !name ? 'Nama proyek wajib diisi.'
    : name.length > NAME_MAX ? `Nama proyek maksimal ${NAME_MAX} karakter.`
    : !isValidProjectKey(key) ? 'Kunci tiket: 2–10 huruf/angka, diawali huruf.'
    : taken ? `Kunci ${key} sudah dipakai proyek lain.`
    : f.startDate && f.dueDate && f.dueDate < f.startDate ? 'Tenggat tidak boleh sebelum tanggal mulai.'
    : canManage && f.budget && !(Number(f.budget) >= 0) ? 'Anggaran tidak valid.'
    : '';

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (problem || !dirty) return;
    updateProject(p.id, {
      name,
      shortName: name,
      // Kunci selalu disimpan agar kunci tiket tidak ikut berubah saat nama proyek diganti.
      key,
      description: f.description.trim(),
      spaceId: f.spaceId,
      clientId: f.clientId || undefined,
      ...(canManageMembers ? { memberIds: f.memberIds } : {}),
      startDate: f.startDate,
      dueDate: f.dueDate,
      ...(canManage ? { budget: Math.round((Number(f.budget) || 0) * 1_000_000) } : {}),
    });
    notify('Proyek diperbarui', keyChanged && ownTasks ? `Kunci tiket kini ${key}-1 dan seterusnya.` : name, 'success');
    onClose();
  };

  const tile = (name.charAt(0) || '?').toUpperCase();
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Pengaturan proyek"
      footer={
        <>
          <span role="status" className={`mr-auto self-center text-[13px] ${problem ? 'font-semibold text-danger' : 'text-arang-muted'}`}>{problem || (dirty ? 'Ada perubahan yang belum disimpan.' : 'Belum ada perubahan.')}</span>
          <button type="button" className="btn btn-outline" onClick={onClose}>Batal</button>
          <button type="submit" form="form-proyek" className="btn btn-primary" disabled={!!problem || !dirty}>Simpan perubahan</button>
        </>
      }
    >
      <form id="form-proyek" onSubmit={save} className="flex flex-col gap-6">
        {/* Pratinjau identitas proyek */}
        <div className="relative overflow-hidden rounded-2xl border border-line" style={{ background: 'linear-gradient(135deg,#F3FAF8 0%,#FFFFFF 55%,#FFF8EA 100%)' }}>
          <div aria-hidden="true" className="h-1.5" style={{ background: 'linear-gradient(90deg,#0F9D8A,#0B5F54 55%,#F1B33C)' }} />
          <div className="flex items-center gap-4 p-5">
            <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-[22px] font-extrabold text-white shadow-[0_6px_16px_rgba(11,95,84,.28)]" style={{ background: 'linear-gradient(135deg,#0F9D8A,#0B5F54)' }}>{tile}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="truncate text-[19px] font-extrabold leading-tight tracking-[-0.02em] text-arang">{name || 'Nama proyek'}</span>
              <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-arang-muted">
                <span className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-1.5 py-0.5 font-mono text-[12px] font-bold text-brand-ink"><Hash size={11} />{key || '—'}</span>
                <span>Contoh tiket: <strong className="font-mono text-arang-body">{(key || 'KEY') + '-' + Math.max(1, ownTasks)}</strong></span>
                <span aria-hidden="true">·</span>
                <span>{ownTasks} tugas</span>
              </span>
            </div>
          </div>
        </div>

        <Section title="Identitas" desc="Nama tampil di sidebar, papan, dan portal klien. Kunci tiket menjadi awalan nomor setiap tugas.">
          <div className="flex flex-col gap-2">
            <Label htmlFor="pj-name" aside={<span className={`text-xs tabular ${name.length > NAME_MAX ? 'text-danger' : 'text-arang-muted'}`}>{name.length}/{NAME_MAX}</span>}>Nama proyek</Label>
            <input id="pj-name" className="input h-11 text-[15px] font-semibold" autoComplete="off" value={f.name} onChange={(e) => set('name', e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pj-key">Kunci tiket</Label>
            <input id="pj-key" className="input h-11 w-full max-w-[200px] font-mono text-[15px] font-bold uppercase tracking-[0.08em]" autoComplete="off" maxLength={10} value={f.key} onChange={(e) => set('key', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            {keyChanged && ownTasks > 0 && !problem ? (
              <span role="note" className="flex items-start gap-2 rounded-lg bg-kunyit-soft px-3 py-2 text-[12.5px] leading-relaxed" style={{ color: '#6B4A00' }}>
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>Kunci {ownTasks} tugas berubah, mis. <strong className="font-mono">{currentKey}-1</strong> menjadi <strong className="font-mono">{key}-1</strong>. Tautan ke tugas tetap berfungsi.</span>
              </span>
            ) : (
              <span className="text-xs text-arang-muted">Tetap sama walau nama proyek diganti, seperti di Jira.</span>
            )}
          </div>
        </Section>

        <Section title="Detail" desc="Ringkasan singkat dan pengelompokan proyek.">
          <div className="flex flex-col gap-2">
            <Label htmlFor="pj-desc">Deskripsi <span className="font-normal text-arang-muted">(opsional)</span></Label>
            <textarea id="pj-desc" className="input min-h-[92px] leading-relaxed" maxLength={2000} placeholder="Tujuan, ruang lingkup, atau catatan penting proyek." value={f.description} onChange={(e) => set('description', e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="pj-space">Space</Label>
              <select id="pj-space" className="input" value={f.spaceId} onChange={(e) => set('spaceId', e.target.value)}>
                {!spaces.some((s) => s.id === f.spaceId) && <option value={f.spaceId}>Lainnya</option>}
                {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="pj-client">Klien</Label>
              <select id="pj-client" className="input" value={f.clientId} onChange={(e) => set('clientId', e.target.value)}>
                <option value="">Proyek internal (tanpa klien)</option>
                {f.clientId && !clients.some((c) => c.id === f.clientId) && <option value={f.clientId}>Klien dihapus</option>}
                {clients.map((c) => <option key={c.id} value={c.id}>{c.company}</option>)}
              </select>
            </div>
          </div>
        </Section>

        <Section title="Anggota proyek" desc={canManageMembers ? 'Hanya orang di daftar ini yang bisa membuka proyek. Pemilik dan admin workspace selalu bisa.' : 'Diatur pemilik, admin, atau pembuat proyek.'}>
          <ul aria-label="Daftar anggota proyek" className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-xl border border-line p-0">
            {inProject.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <Avatar userId={u.id} size={30} />
                <span className="flex min-w-0 flex-1 flex-col leading-tight"><span className="truncate text-[13.5px] font-semibold text-arang">{u.name}{u.id === me.id ? ' (Anda)' : ''}</span><span className="truncate text-xs text-arang-muted">{u.id === p.ownerId ? 'Pembuat proyek' : u.email}</span></span>
                {canManageMembers && u.id !== p.ownerId && <button type="button" aria-label={`Keluarkan ${u.name} dari proyek`} title="Keluarkan dari proyek" className="btn-icon h-8 w-8 border-0 text-arang-muted hover:bg-danger-soft hover:text-danger" onClick={() => set('memberIds', f.memberIds.filter((x) => x !== u.id))}><X size={15} /></button>}
              </li>
            ))}
            {!inProject.length && <li className="px-3.5 py-3 text-[13px] text-arang-muted">Belum ada anggota. Hanya pemilik dan admin workspace yang bisa membuka proyek ini.</li>}
          </ul>
          {canManageMembers ? (
            candidates.length > 0 ? (
              <div className="flex items-center gap-2">
                <UserPlus size={16} className="shrink-0 text-arang-muted" />
                <label htmlFor="pj-add" className="sr-only">Tambah anggota proyek</label>
                <select id="pj-add" className="input" value="" onChange={(e) => e.target.value && set('memberIds', [...f.memberIds, e.target.value])}>
                  <option value="">Tambah anggota ke proyek…</option>
                  {candidates.map((u) => <option key={u.id} value={u.id}>{u.name}{u.email ? ` · ${u.email}` : ''}</option>)}
                </select>
              </div>
            ) : <span className="text-xs text-arang-muted">Semua anggota workspace sudah ada di proyek ini. Undang orang baru lewat Pengaturan → Anggota tim.</span>
          ) : <span className="flex items-center gap-1.5 text-xs text-arang-muted"><Lock size={12} />Anda bisa melihat daftar ini, tetapi tidak bisa mengubahnya.</span>}
        </Section>

        <Section title="Jadwal & anggaran" desc={canManage ? 'Tanggal dipakai linimasa dan pengingat. Anggaran hanya terlihat pemilik dan admin.' : 'Tanggal dipakai linimasa dan pengingat tenggat.'}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="pj-start">Tanggal mulai</Label>
              <input id="pj-start" type="date" className="input" value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="pj-due">Tenggat</Label>
              <input id="pj-due" type="date" className="input" min={f.startDate || undefined} value={f.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
            </div>
          </div>
          {canManage && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="pj-budget" aside={f.budget && Number(f.budget) > 0 ? <span className="text-xs text-arang-muted">{rupiah(Number(f.budget) * 1_000_000)}</span> : undefined}>Anggaran (juta rupiah)</Label>
              <input id="pj-budget" type="number" min={0} step="any" className="input w-full max-w-[240px]" placeholder="0" value={f.budget} onChange={(e) => set('budget', e.target.value)} />
            </div>
          )}
        </Section>

        {canManage && (
          <section aria-label="Zona berbahaya" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#F3C6C1] bg-[#FFF8F7] p-5">
            <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
              <h3 className="m-0 text-[14px] font-bold text-danger">Zona berbahaya</h3>
              <p className="m-0 text-[12.5px] leading-relaxed text-arang-body">Hapus proyek beserta semua tugas, komentar, dan lampirannya untuk seluruh tim. Tindakan ini tidak bisa dibatalkan.</p>
            </div>
            <button type="button" className="btn btn-outline btn-sm text-danger" onClick={onDelete}><Trash2 size={14} />Hapus proyek</button>
          </section>
        )}
      </form>
    </Modal>
  );
};
