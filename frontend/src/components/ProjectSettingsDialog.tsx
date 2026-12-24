import React, { useMemo, useState } from 'react';
import { AlertTriangle, Hash, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { isValidProjectKey, projectKey, rupiah } from '../lib/format';
import type { Component, Project, ProjectMember, ProjectRole, ProjectVersion, Swimlane, TaskStatus, VersionStatus } from '../types';
import { Modal } from './ui';
import { STATUS, SWIMLANES, VERSION_STATUS, VERSION_STATUS_ORDER } from '../lib/meta';
import { confirmDialog } from './Confirm';

const NAME_MAX = 120;

const PROJECT_ROLE_LABEL: Record<ProjectRole, string> = { manager: 'Manajer', member: 'Anggota', viewer: 'Penonton' };
const PROJECT_ROLES: ProjectRole[] = ['manager', 'member', 'viewer'];

interface ComponentDraft { name: string; leadId: string; description: string; }
interface VersionDraft { name: string; status: VersionStatus; startDate: string; releaseDate: string; description: string; }
const blankComponent = (): ComponentDraft => ({ name: '', leadId: '', description: '' });
const blankVersion = (): VersionDraft => ({ name: '', status: 'unreleased', startDate: '', releaseDate: '', description: '' });

/** Anggota proyek awal: pakai `members` bila ada, lengkapi dari `memberIds`, dan pastikan pembuat selalu Manajer. */
function initialMembersOf(p: Project): ProjectMember[] {
  const out: ProjectMember[] = [];
  const seen = new Set<string>();
  for (const m of p.members ?? []) {
    if (!m?.userId || seen.has(m.userId)) continue;
    seen.add(m.userId);
    out.push({ userId: m.userId, role: m.userId === p.ownerId ? 'manager' : m.role });
  }
  for (const id of p.memberIds ?? []) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ userId: id, role: id === p.ownerId ? 'manager' : 'member' });
  }
  if (p.ownerId && !seen.has(p.ownerId)) out.unshift({ userId: p.ownerId, role: 'manager' });
  return out;
}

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
  const {
    projects, spaces, clients, tasks, users, components, versions, can, canManageProject, canManageProjectMembers,
    updateProject, notify, createComponent, updateComponent, deleteComponent, createVersion, updateVersion, deleteVersion,
  } = useApp();
  const canBudget = can('keuangan.view');
  const p = projects.find((x) => x.id === projectId);
  const canDeleteProject = can('proyek.delete') && !!p && canManageProject(p.id);
  const canEditMembers = !!p && canManageProjectMembers(p.id);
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
    enableEpics: !!p.enableEpics,
    enableSprints: !!p.enableSprints,
    boardSwimlane: (p.boardSwimlane ?? 'none') as Swimlane,
    wipTodo: p.wipLimits?.todo ? String(p.wipLimits.todo) : '',
    wipInProgress: p.wipLimits?.in_progress ? String(p.wipLimits.in_progress) : '',
    wipReview: p.wipLimits?.review ? String(p.wipLimits.review) : '',
    wipDone: p.wipLimits?.done ? String(p.wipLimits.done) : '',
  }), [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const initialMembers = useMemo(() => (p ? initialMembersOf(p) : []), [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState(initial);
  const [members, setMembers] = useState<ProjectMember[]>(initialMembers);
  const [newComp, setNewComp] = useState<ComponentDraft>(blankComponent);
  const [editComp, setEditComp] = useState<string | null>(null);
  const [compDraft, setCompDraft] = useState<ComponentDraft>(blankComponent);
  const [newVer, setNewVer] = useState<VersionDraft>(blankVersion);
  const [editVer, setEditVer] = useState<string | null>(null);
  const [verDraft, setVerDraft] = useState<VersionDraft>(blankVersion);
  if (!p || !f || !initial) return null;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });

  const projectComponents = components.filter((c) => c.projectId === p.id).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  const projectVersions = versions
    .filter((v) => v.projectId === p.id)
    .sort((a, b) => VERSION_STATUS_ORDER.indexOf(a.status) - VERSION_STATUS_ORDER.indexOf(b.status) || a.name.localeCompare(b.name, 'id'));
  const countComponent = (id: string) => tasks.filter((t) => t.projectId === p.id && t.componentId === id).length;
  const countVersion = (id: string) => tasks.filter((t) => t.projectId === p.id && t.fixVersionId === id).length;
  const compInvalid = !newComp.name.trim();
  const editCompInvalid = !compDraft.name.trim();
  const verProblem = (d: VersionDraft) => {
    if (!d.name.trim()) return d.startDate || d.releaseDate || d.description.trim() ? 'Nama versi wajib diisi.' : '';
    if (d.startDate && d.releaseDate && d.startDate > d.releaseDate) return 'Tanggal rilis tidak boleh sebelum tanggal mulai.';
    return '';
  };
  const verInvalid = !newVer.name.trim() || !!verProblem(newVer);
  const editVerInvalid = !verDraft.name.trim() || !!verProblem(verDraft);

  const addComponent = () => {
    if (compInvalid) return;
    const created = createComponent({ projectId: p.id, name: newComp.name, leadId: newComp.leadId || undefined, description: newComp.description });
    if (created) setNewComp(blankComponent());
  };
  const startEditComponent = (c: Component) => {
    setEditComp(c.id);
    setCompDraft({ name: c.name, leadId: c.leadId || '', description: c.description });
  };
  const saveEditComponent = (id: string) => {
    if (editCompInvalid) return;
    updateComponent(id, { name: compDraft.name, leadId: compDraft.leadId, description: compDraft.description });
    setEditComp(null);
  };
  const removeComponent = async (c: Component) => {
    const ok = await confirmDialog(`Hapus komponen "${c.name}"? Tugas yang memakai komponen ini akan dilepas.`);
    if (ok) { deleteComponent(c.id); if (editComp === c.id) setEditComp(null); }
  };
  const addVersion = () => {
    if (verInvalid) return;
    const created = createVersion({ projectId: p.id, ...newVer });
    if (created) setNewVer(blankVersion());
  };
  const startEditVersion = (v: ProjectVersion) => {
    setEditVer(v.id);
    setVerDraft({ name: v.name, status: v.status, startDate: v.startDate || '', releaseDate: v.releaseDate || '', description: v.description });
  };
  const saveEditVersion = (id: string) => {
    if (editVerInvalid) return;
    updateVersion(id, { ...verDraft });
    setEditVer(null);
  };
  const removeVersion = async (v: ProjectVersion) => {
    const ok = await confirmDialog(`Hapus versi rilis "${v.name}"? Tugas yang memakai versi ini akan dilepas.`);
    if (ok) { deleteVersion(v.id); if (editVer === v.id) setEditVer(null); }
  };

  const name = f.name.trim();
  const key = f.key.trim().toUpperCase();
  const taken = projects.some((x) => x.id !== p.id && projectKey(x) === key);
  const ownTasks = tasks.filter((t) => t.projectId === p.id).length;
  const keyChanged = key !== currentKey;
  const fieldDirty = JSON.stringify({ ...f, name, key }) !== JSON.stringify(initial);
  const membersDirty = canEditMembers && JSON.stringify(members) !== JSON.stringify(initialMembers);
  const dirty = fieldDirty || membersDirty;
  const hasManager = members.some((m) => m.role === 'manager');
  const wipEntries: [TaskStatus, string][] = [
    ['todo', f.wipTodo], ['in_progress', f.wipInProgress], ['review', f.wipReview], ['done', f.wipDone],
  ];
  const wipInvalid = wipEntries.some(([, v]) => v.trim() !== '' && (!Number.isInteger(Number(v)) || Number(v) < 1 || Number(v) > 999));
  const problem =
    !name ? 'Nama proyek wajib diisi.'
    : name.length > NAME_MAX ? `Nama proyek maksimal ${NAME_MAX} karakter.`
    : !isValidProjectKey(key) ? 'Kunci tiket: 2–10 huruf/angka, diawali huruf.'
    : taken ? `Kunci ${key} sudah dipakai proyek lain.`
    : f.startDate && f.dueDate && f.dueDate < f.startDate ? 'Tenggat tidak boleh sebelum tanggal mulai.'
    : canBudget && f.budget && !(Number(f.budget) >= 0) ? 'Anggaran tidak valid.'
    : wipInvalid ? 'Batas WIP harus bilangan bulat 1–999 atau kosong.'
    : membersDirty && !hasManager ? 'Proyek harus memiliki minimal satu Manajer.'
    : '';

  const ownerId = p.ownerId;
  const changeRole = (userId: string, role: ProjectRole) => {
    if (userId === ownerId) return;
    setMembers((list) => list.map((m) => (m.userId === userId ? { ...m, role } : m)));
  };
  const removeMember = (userId: string) => {
    if (userId === ownerId) return;
    setMembers((list) => list.filter((m) => m.userId !== userId));
  };
  const addMember = (userId: string) => {
    if (!userId || members.some((m) => m.userId === userId)) return;
    setMembers((list) => [...list, { userId, role: userId === ownerId ? 'manager' : 'member' }]);
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (problem || !dirty) return;
    const finalMembers = members.map((m) => ({ userId: m.userId, role: (m.userId === ownerId ? 'manager' : m.role) as ProjectRole }));
    updateProject(p.id, {
      name,
      shortName: name,
      // Kunci selalu disimpan agar kunci tiket tidak ikut berubah saat nama proyek diganti.
      key,
      description: f.description.trim(),
      spaceId: f.spaceId,
      clientId: f.clientId || undefined,
      startDate: f.startDate,
      dueDate: f.dueDate,
      ...(canBudget ? { budget: Math.round((Number(f.budget) || 0) * 1_000_000) } : {}),
      enableEpics: f.enableEpics,
      enableSprints: f.enableSprints,
      boardSwimlane: f.boardSwimlane,
      wipLimits: Object.fromEntries(wipEntries.filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, Number(v)])),
      ...(membersDirty ? { members: finalMembers, memberIds: finalMembers.map((m) => m.userId) } : {}),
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

        <Section title="Jadwal & anggaran" desc={canBudget ? 'Tanggal dipakai linimasa dan pengingat. Anggaran hanya terlihat peran dengan akses keuangan.' : 'Tanggal dipakai linimasa dan pengingat tenggat.'}>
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
          {canBudget && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="pj-budget" aside={f.budget && Number(f.budget) > 0 ? <span className="text-xs text-arang-muted">{rupiah(Number(f.budget) * 1_000_000)}</span> : undefined}>Anggaran (juta rupiah)</Label>
              <input id="pj-budget" type="number" min={0} step="any" className="input w-full max-w-[240px]" placeholder="0" value={f.budget} onChange={(e) => set('budget', e.target.value)} />
            </div>
          )}
        </Section>

        <Section title="Papan & perencanaan" desc="Fitur opsional per proyek. Tugas tetap memakai alur Ide → Dikerjakan → Review → Rampung.">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-white px-3 py-2.5">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={f.enableEpics} onChange={(e) => set('enableEpics', e.target.checked)} style={{ accentColor: '#0B7A6B' }} />
              <span className="flex flex-col gap-0.5"><span className="text-[13.5px] font-semibold">Aktifkan Epic</span><span className="text-xs text-arang-muted">Tugas dapat berjenis Epic dan dihubungkan ke Epic induk.</span></span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-white px-3 py-2.5">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={f.enableSprints} onChange={(e) => set('enableSprints', e.target.checked)} style={{ accentColor: '#0B7A6B' }} />
              <span className="flex flex-col gap-0.5"><span className="text-[13.5px] font-semibold">Aktifkan Sprint & Backlog</span><span className="text-xs text-arang-muted">Backlog berisi tugas tanpa sprint; hanya satu sprint aktif per proyek.</span></span>
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pj-swimlane">Swimlane papan</Label>
            <select id="pj-swimlane" className="input w-full max-w-[280px]" value={f.boardSwimlane} onChange={(e) => set('boardSwimlane', e.target.value as Swimlane)}>
              {SWIMLANES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            <span className="text-xs text-arang-muted">Kelompokkan kartu di papan berdasarkan bidang yang dipilih.</span>
          </div>
          <div className="flex flex-col gap-2">
            <span className="field-label">Batas WIP per status</span>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {wipEntries.map(([st, val], i) => (
                <div key={st} className="flex flex-col gap-1.5">
                  <label htmlFor={`pj-wip-${st}`} className="text-xs font-semibold text-arang-body">{STATUS[st].label}</label>
                  <input
                    id={`pj-wip-${st}`}
                    type="number" min={1} max={999} step={1} className="input input-sm" placeholder="Tanpa batas"
                    value={val}
                    onChange={(e) => set(
                      (['wipTodo', 'wipInProgress', 'wipReview', 'wipDone'] as const)[i],
                      e.target.value,
                    )}
                  />
                </div>
              ))}
            </div>
            <span className="text-xs text-arang-muted">Kosongkan bila tanpa batas. Perpindahan kartu yang melampaui batas ditolak server.</span>
          </div>
        </Section>

        <Section title="Komponen" desc="Kelompokkan tugas berdasarkan bagian produk atau modul. Tugas dapat ditautkan ke satu komponen.">
          <div className="flex flex-col gap-2">
            {projectComponents.map((c) => {
              const lead = c.leadId ? users.find((u) => u.id === c.leadId) : undefined;
              const editing = editComp === c.id;
              return (
                <div key={c.id} className="rounded-lg border border-line bg-white p-3">
                  {editing ? (
                    <div className="flex flex-col gap-2">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input aria-label="Nama komponen" className="input input-sm" placeholder="Nama komponen" value={compDraft.name} onChange={(e) => setCompDraft({ ...compDraft, name: e.target.value })} />
                        <select aria-label="Pemilik komponen" className="input input-sm" value={compDraft.leadId} onChange={(e) => setCompDraft({ ...compDraft, leadId: e.target.value })}>
                          <option value="">Tanpa pemilik</option>
                          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                      </div>
                      <input aria-label="Deskripsi komponen" className="input input-sm" placeholder="Deskripsi (opsional)" value={compDraft.description} onChange={(e) => setCompDraft({ ...compDraft, description: e.target.value })} />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn btn-primary btn-sm" disabled={editCompInvalid} onClick={() => saveEditComponent(c.id)}>Simpan</button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditComp(null)}>Batal</button>
                        <button type="button" className="btn btn-outline btn-sm ml-auto text-danger" onClick={() => removeComponent(c)}><Trash2 size={13} />Hapus</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-[13.5px] font-semibold text-arang">{c.name}</span>
                        <span className="text-xs text-arang-muted">{lead ? `Pemilik: ${lead.name}` : 'Tanpa pemilik'} · {countComponent(c.id)} tugas</span>
                        {c.description && <span className="text-xs leading-relaxed text-arang-body">{c.description}</span>}
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" aria-label={`Ubah komponen ${c.name}`} title="Ubah komponen" className="btn-icon h-8 w-8" onClick={() => startEditComponent(c)}><Pencil size={14} /></button>
                        <button type="button" aria-label={`Hapus komponen ${c.name}`} title="Hapus komponen" className="btn-icon h-8 w-8 text-danger" onClick={() => removeComponent(c)}><Trash2 size={14} /></button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {!projectComponents.length && <span className="text-xs text-arang-muted">Belum ada komponen di proyek ini.</span>}
          </div>
          <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-canvas p-3">
            <span className="text-[12.5px] font-bold text-arang-body">Komponen baru</span>
            <div className="grid gap-2 sm:grid-cols-2">
              <input aria-label="Nama komponen baru" className="input input-sm" placeholder="Nama komponen, mis. Pembayaran" value={newComp.name} onChange={(e) => setNewComp({ ...newComp, name: e.target.value })} />
              <select aria-label="Pemilik komponen baru" className="input input-sm" value={newComp.leadId} onChange={(e) => setNewComp({ ...newComp, leadId: e.target.value })}>
                <option value="">Tanpa pemilik</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <input aria-label="Deskripsi komponen baru" className="input input-sm" placeholder="Deskripsi (opsional)" value={newComp.description} onChange={(e) => setNewComp({ ...newComp, description: e.target.value })} />
            <button type="button" className="btn btn-primary btn-sm self-start" disabled={compInvalid} onClick={addComponent}><Plus size={14} />Tambah komponen</button>
          </div>
        </Section>

        <Section title="Versi rilis" desc="Rencanakan rilis produk dan tandai tugas yang ikut dalam versi. Status versi: belum rilis, sudah rilis, atau diarsipkan.">
          <div className="flex flex-col gap-2">
            {projectVersions.map((v) => {
              const meta = VERSION_STATUS[v.status];
              const editing = editVer === v.id;
              return (
                <div key={v.id} className="rounded-lg border border-line bg-white p-3">
                  {editing ? (
                    <div className="flex flex-col gap-2">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input aria-label="Nama versi rilis" className="input input-sm" placeholder="Nama versi, mis. v1.0" value={verDraft.name} onChange={(e) => setVerDraft({ ...verDraft, name: e.target.value })} />
                        <select aria-label="Status versi rilis" className="input input-sm" value={verDraft.status} onChange={(e) => setVerDraft({ ...verDraft, status: e.target.value as VersionStatus })}>
                          {VERSION_STATUS_ORDER.map((s) => <option key={s} value={s}>{VERSION_STATUS[s].label}</option>)}
                        </select>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="flex flex-col gap-1 text-[12px] font-semibold text-arang-body">Tanggal mulai
                          <input type="date" className="input input-sm" value={verDraft.startDate} onChange={(e) => setVerDraft({ ...verDraft, startDate: e.target.value })} />
                        </label>
                        <label className="flex flex-col gap-1 text-[12px] font-semibold text-arang-body">Tanggal rilis
                          <input type="date" className="input input-sm" value={verDraft.releaseDate} min={verDraft.startDate || undefined} onChange={(e) => setVerDraft({ ...verDraft, releaseDate: e.target.value })} />
                        </label>
                      </div>
                      <input aria-label="Deskripsi versi rilis" className="input input-sm" placeholder="Deskripsi (opsional)" value={verDraft.description} onChange={(e) => setVerDraft({ ...verDraft, description: e.target.value })} />
                      {verProblem(verDraft) && <span role="alert" className="text-xs font-semibold text-danger">{verProblem(verDraft)}</span>}
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn btn-primary btn-sm" disabled={editVerInvalid} onClick={() => saveEditVersion(v.id)}>Simpan</button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditVer(null)}>Batal</button>
                        <button type="button" className="btn btn-outline btn-sm ml-auto text-danger" onClick={() => removeVersion(v)}><Trash2 size={13} />Hapus</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold text-arang">
                          {v.name}
                          <span className="rounded-md px-1.5 py-[2px] text-[11px] font-bold" style={{ background: meta.bg, color: meta.fg }}>{meta.label}</span>
                        </span>
                        <span className="text-xs text-arang-muted">
                          Mulai {v.startDate || '–'} · Rilis {v.releaseDate || '–'} · {countVersion(v.id)} tugas
                        </span>
                        {v.description && <span className="text-xs leading-relaxed text-arang-body">{v.description}</span>}
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" aria-label={`Ubah versi ${v.name}`} title="Ubah versi" className="btn-icon h-8 w-8" onClick={() => startEditVersion(v)}><Pencil size={14} /></button>
                        <button type="button" aria-label={`Hapus versi ${v.name}`} title="Hapus versi" className="btn-icon h-8 w-8 text-danger" onClick={() => removeVersion(v)}><Trash2 size={14} /></button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {!projectVersions.length && <span className="text-xs text-arang-muted">Belum ada versi rilis di proyek ini.</span>}
          </div>
          <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-canvas p-3">
            <span className="text-[12.5px] font-bold text-arang-body">Versi rilis baru</span>
            <div className="grid gap-2 sm:grid-cols-2">
              <input aria-label="Nama versi baru" className="input input-sm" placeholder="Nama versi, mis. v1.0" value={newVer.name} onChange={(e) => setNewVer({ ...newVer, name: e.target.value })} />
              <select aria-label="Status versi baru" className="input input-sm" value={newVer.status} onChange={(e) => setNewVer({ ...newVer, status: e.target.value as VersionStatus })}>
                {VERSION_STATUS_ORDER.map((s) => <option key={s} value={s}>{VERSION_STATUS[s].label}</option>)}
              </select>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[12px] font-semibold text-arang-body">Tanggal mulai
                <input type="date" className="input input-sm" value={newVer.startDate} onChange={(e) => setNewVer({ ...newVer, startDate: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1 text-[12px] font-semibold text-arang-body">Tanggal rilis
                <input type="date" className="input input-sm" value={newVer.releaseDate} min={newVer.startDate || undefined} onChange={(e) => setNewVer({ ...newVer, releaseDate: e.target.value })} />
              </label>
            </div>
            <input aria-label="Deskripsi versi baru" className="input input-sm" placeholder="Deskripsi (opsional)" value={newVer.description} onChange={(e) => setNewVer({ ...newVer, description: e.target.value })} />
            {verProblem(newVer) && <span role="alert" className="text-xs font-semibold text-danger">{verProblem(newVer)}</span>}
            <button type="button" className="btn btn-primary btn-sm self-start" disabled={verInvalid} onClick={addVersion}><Plus size={14} />Tambah versi</button>
          </div>
        </Section>

        <Section title="Anggota proyek" desc="Manajer mengatur proyek dan anggota. Anggota mengerjakan tugas & komentar. Penonton hanya bisa membaca.">
          <div className="flex flex-col gap-2">
            {members.map((m) => {
              const u = users.find((x) => x.id === m.userId);
              const isOwner = m.userId === ownerId;
              return (
                <div key={m.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13.5px] font-semibold">{u?.name ?? 'Anggota'}</span>
                    {isOwner && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-bold text-brand-ink">Pembuat proyek</span>}
                  </div>
                  {canEditMembers && !isOwner ? (
                    <div className="flex items-center gap-1.5">
                      <label className="sr-only" htmlFor={`pm-role-${m.userId}`}>Peran {u?.name ?? ''}</label>
                      <select id={`pm-role-${m.userId}`} className="input input-sm w-auto" value={m.role} onChange={(e) => changeRole(m.userId, e.target.value as ProjectRole)}>
                        {PROJECT_ROLES.map((r) => <option key={r} value={r}>{PROJECT_ROLE_LABEL[r]}</option>)}
                      </select>
                      <button type="button" aria-label={`Keluarkan ${u?.name ?? 'anggota'}`} title="Keluarkan dari proyek" className="btn-icon h-8 w-8 hover:text-danger" onClick={() => removeMember(m.userId)}><Trash2 size={14} /></button>
                    </div>
                  ) : (
                    <span className="rounded-md bg-canvas px-2 py-1 text-[12px] font-bold text-arang-body">{PROJECT_ROLE_LABEL[m.role] ?? m.role}</span>
                  )}
                </div>
              );
            })}
            {canEditMembers && (
              <>
                <label htmlFor="pm-add" className="sr-only">Tambah anggota proyek</label>
                <select id="pm-add" className="input w-full max-w-[280px]" value="" onChange={(e) => addMember(e.target.value)}>
                  <option value="">+ Tambah anggota…</option>
                  {users.filter((u) => !members.some((m) => m.userId === u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
                {!hasManager && <span role="alert" className="text-xs font-semibold text-danger">Proyek harus memiliki minimal satu Manajer.</span>}
              </>
            )}
            {!canEditMembers && <span className="text-xs text-arang-muted">Peran Anda tidak dapat mengubah anggota proyek.</span>}
          </div>
        </Section>

        {canDeleteProject && (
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
