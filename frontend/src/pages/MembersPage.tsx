import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { href, useRoute } from '../store/router';
import { Avatar, Empty, Field, PageHeader, Pill, Progress } from '../components/ui';
import { limitText, planOf, usePlanCatalog } from '../lib/plans';
import { ApiError, api } from '../lib/api';
import type { ApiInvite, ApiMember, ApiRole } from '../lib/api';
import { Select } from '../components/Select';
import { RoleAccessEditor } from '../components/RoleAccessEditor';

import { confirmDialog } from '../components/Confirm';
const ROLE_LABEL: Record<string, string> = { owner: 'Pemilik', admin: 'Pengelola', member: 'Anggota', finance: 'Keuangan', viewer: 'Klien' };
const PROJECT_ROLE_LABEL: Record<string, string> = { manager: 'Manajer', member: 'Anggota', viewer: 'Penonton' };

/** Halaman anggota workspace: tab Anggota (daftar tim, peran, undangan) dan tab Peran & akses (matriks izin). */
export const MembersPage: React.FC = () => {
  const route = useRoute();
  const tab = route.page === 'anggota' && route.tab === 'peran' ? 'peran' : 'anggota';
  const { workspace, users, me, mode, setModal, removeMemberRecord, notify, can, projects } = useApp();
  const server = mode === 'server';
  const canView = can('anggota.view');
  const canManage = can('anggota.manage');
  const canChangeRole = can('anggota.role');
  const canManageRoles = can('peran.manage');
  const catalog = usePlanCatalog();
  const limit = planOf(catalog, workspace.plan)?.limits.members ?? null;

  const [members, setMembers] = useState<ApiMember[]>([]);
  const [invites, setInvites] = useState<ApiInvite[]>([]);
  const [roles, setRoles] = useState<ApiRole[]>([]);
  const [email, setEmail] = useState('');
  const [roleKey, setRoleKey] = useState('member');
  const [projectId, setProjectId] = useState('');
  const [projectRole, setProjectRole] = useState('member');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ email: string; emailed: boolean } | null>(null);

  const canSeeRoles = canView || canManageRoles;
  const reload = useCallback(async () => {
    if (!server) return;
    try {
      const [m, i, r] = await Promise.all([
        canView ? api.members() : Promise.resolve({ members: [] as ApiMember[] }),
        canManage ? api.invites() : Promise.resolve({ invites: [] as ApiInvite[] }),
        canSeeRoles ? api.roles() : Promise.resolve({ roles: [] as ApiRole[] }),
      ]);
      setMembers(m.members);
      setInvites(i.invites);
      setRoles(r.roles);
      setRoleKey((cur) => {
        const available = r.roles.filter((x) => !x.is_owner);
        if (available.some((x) => x.key === cur)) return cur;
        return available.find((x) => x.key === 'member')?.key ?? available[0]?.key ?? '';
      });
    } catch { /* tampil kosong jika server tidak terjangkau */ }
  }, [server, canView, canManage, canSeeRoles]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    setProjectId((cur) => (cur && projects.some((p) => p.id === cur) ? cur : (projects[0]?.id ?? '')));
  }, [projects]);

  const fail = (e: unknown) => notify('Gagal', e instanceof ApiError ? e.message : 'Terjadi kesalahan.');
  const roleMap = useMemo(() => new Map(roles.map((r) => [r.key, r])), [roles]);
  const roleName = (key: string, fallback?: string) => roleMap.get(key)?.name ?? fallback ?? ROLE_LABEL[key] ?? key;
  const assignable = useMemo(() => roles.filter((x) => !x.is_owner), [roles]);
  const roleOf = (userId: string): string | undefined => members.find((m) => `u${m.id}` === userId)?.role;
  const accId = (userId: string) => (userId.startsWith('u') ? Number(userId.slice(1)) : NaN);
  // Peran yang hanya melihat proyek yang ditugaskan wajib punya proyek tujuan di undangan.
  const needsProject = !!roleMap.get(roleKey)?.permissions?.includes('proyek.scope_assigned');
  const projectRequired = projects.length > 0 || needsProject;

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleKey) return;
    if (projectRequired && !projectId) return;
    setBusy(true);
    try {
      const r = await api.invite(email.trim(), roleKey, projectId || undefined, projectId ? projectRole : undefined);
      setFresh({ email: r.email, emailed: r.emailed });
      setEmail('');
      await reload();
    } catch (ex) { fail(ex); } finally { setBusy(false); }
  };

  if (!server) {
    return <div className="flex flex-col gap-5 px-4 py-6 sm:px-8"><PageHeader eyebrow="Workspace" title="Anggota" /><Empty title="Butuh akun server" text="Daftar anggota hanya tersedia setelah masuk dengan akun." /></div>;
  }

  const tabs = (
    <div role="navigation" aria-label="Navigasi anggota" className="inline-flex w-fit gap-1 rounded-[10px] bg-canvas-seg p-1 text-sm">
      <a href={href.anggota} aria-current={tab === 'anggota' ? 'page' : undefined} className="flex h-9 items-center rounded-lg px-3.5" style={tab === 'anggota' ? { background: '#fff', color: '#1F2933', fontWeight: 700 } : { color: '#3D4750' }}>Anggota</a>
      {canSeeRoles && <a href={href.peran} aria-current={tab === 'peran' ? 'page' : undefined} className="flex h-9 items-center rounded-lg px-3.5" style={tab === 'peran' ? { background: '#fff', color: '#1F2933', fontWeight: 700 } : { color: '#3D4750' }}>Peran &amp; akses</a>}
    </div>
  );

  if (tab === 'peran') {
    return (
      <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
        <PageHeader eyebrow="Workspace" title="Anggota & Peran">
          <span className="btn btn-outline pointer-events-none"><ShieldCheck size={15} />{roles.length} peran</span>
        </PageHeader>
        {tabs}
        <RoleAccessEditor canEdit={canManageRoles} onChanged={() => { void reload(); }} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
      <PageHeader eyebrow="Workspace" title="Anggota">
        {canManage && <button type="button" className="btn btn-primary" onClick={async () => document.getElementById('inv-email')?.focus()}><UserPlus size={16} />Undang anggota</button>}
      </PageHeader>
      {tabs}

      <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[13px] text-arang-muted">Anggota workspace</span>
          <span className="text-xl font-extrabold">{users.length}{limit !== null ? ` / ${limit}` : ''} orang</span>
          <span className="text-[13px] text-arang-muted">Paket {workspace.plan.charAt(0).toUpperCase() + workspace.plan.slice(1)} · {limit !== null ? `batas ${limit} anggota` : 'tanpa batas anggota'}</span>
        </div>
        {limit !== null && <div className="min-w-[220px] flex-1"><Progress value={Math.min(100, (users.length / Math.max(1, limit)) * 100)} h={8} /></div>}
      </section>

      <section className="card flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="card-title">Daftar anggota</h2>
          <span className="text-[13px] text-arang-muted">
            {canManage
              ? (canChangeRole ? 'Anda dapat mengundang, mengeluarkan, dan mengubah peran anggota.' : 'Anda dapat mengundang dan mengeluarkan anggota; perubahan peran membutuhkan izin ubah peran.')
              : 'Peran Anda tidak dapat mengelola anggota.'}
          </span>
        </div>
        <div className="flex flex-col">
          {users.map((u) => {
            const r = (u.id === me.id ? me.role : roleOf(u.id)) ?? u.role;
            const legacy = Number.isNaN(accId(u.id)); // catatan anggota lama tanpa akun
            const real = server && !legacy;
            const isOwnerRow = r === 'owner' || !!roleMap.get(r)?.is_owner;
            return (
              <div key={u.id} className="flex flex-wrap items-center gap-3 border-t border-line-soft py-3 first:border-0 first:pt-0">
                <Avatar userId={u.id} size={36} />
                <div className="min-w-0 flex-1 text-sm"><div className="font-bold">{u.name}{u.id === me.id && <span className="font-normal text-arang-muted"> (kamu)</span>}</div><div className="truncate text-arang-muted">{u.email || 'tanpa email'}</div></div>
                {legacy && <Pill bg="#FDF3DC" fg="#6B4A00" className="font-bold">Tanpa akun</Pill>}
                {real && canChangeRole && u.id !== me.id && !isOwnerRow && assignable.length > 0 ? (
                  <><label className="sr-only" htmlFor={`r-${u.id}`}>Peran {u.name}</label><Select id={`r-${u.id}`} className="input input-sm w-auto" value={r} onChange={(e) => api.setRole(accId(u.id), e.target.value).then(() => { notify('Peran diperbarui', undefined, 'success'); return reload(); }).catch(fail)}>{assignable.map((x) => <option key={x.id} value={x.key}>{x.name}</option>)}</Select></>
                ) : <Pill bg="#ECEEEA" fg="#3D4750" className="font-bold">{roleName(r, u.roleName ?? u.title)}</Pill>}
                {canManage && u.id !== me.id && !isOwnerRow && (legacy || real) && (
                  <button type="button" aria-label={`Keluarkan ${u.name}`} className="btn-icon" onClick={async () => { if (!(await confirmDialog(`Keluarkan ${u.name} dari workspace?`))) return; (legacy ? Promise.resolve() : api.removeMember(accId(u.id))).then(() => { removeMemberRecord(u.id); notify('Anggota dikeluarkan'); return reload(); }).catch(fail); }}><Trash2 size={15} /></button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {canManage ? (
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="card-title">Undang anggota baru</h2>
          <span className="text-[13px] text-arang-muted">Undangan dikirim via email ke alamat yang dimasukkan. Pengundang menentukan peran workspace serta proyek dan peran proyek. Orang yang menerima email mendaftar lewat tautan tersebut, lalu otomatis bergabung dengan pilihan tersebut.</span>
          <form onSubmit={sendInvite} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1"><Field label="Email" htmlFor="inv-email"><input id="inv-email" type="email" required className="input input-sm h-11" placeholder="nama@perusahaan.com" value={email} onChange={(e) => setEmail(e.target.value)} /></Field></div>
            <Field label="Peran workspace" htmlFor="inv-role"><Select id="inv-role" className="input input-sm h-11" value={roleKey} onChange={(e) => setRoleKey(e.target.value)}>{assignable.map((r) => <option key={r.id} value={r.key}>{r.name}</option>)}</Select></Field>
            {projects.length > 0 && (
              <>
                <Field label="Proyek" htmlFor="inv-project"><Select id="inv-project" className="input input-sm h-11" value={projectId} onChange={(e) => setProjectId(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
                <Field label="Peran di proyek" htmlFor="inv-project-role"><Select id="inv-project-role" className="input input-sm h-11" value={projectRole} onChange={(e) => setProjectRole(e.target.value)}>{Object.entries(PROJECT_ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              </>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy || !roleKey || (projectRequired && !projectId)}>{busy ? 'Membuat…' : 'Buat undangan'}</button>
          </form>
          {needsProject && !projectId && (
            <span role="status" className="text-xs text-arang-muted">Peran ini hanya melihat proyek yang ditugaskan. Buat proyek dulu, lalu pilih proyek untuk undangan ini, atau pilih peran lain.</span>
          )}
          {fresh && (
            <div className="flex flex-col gap-1 rounded-lg border border-line bg-white p-3 text-sm">
              <span className="text-xs text-arang-muted">{fresh.emailed ? `Email undangan sudah dikirim ke ${fresh.email}.` : `Email gagal dikirim ke ${fresh.email}.`}</span>
            </div>
          )}
          {invites.length > 0 && (
            <div className="flex flex-col"><span className="mb-1 text-xs font-bold text-arang-muted">UNDANGAN MENUNGGU</span>
              {invites.map((i) => (
                <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft py-2 text-sm"><span>{i.email} <span className="text-arang-muted">· {roleName(i.role, i.role_name)}{i.project_name ? ` · ${i.project_name} (${i.project_role_name ?? PROJECT_ROLE_LABEL[i.project_role ?? ''] ?? i.project_role})` : ''}</span></span>
                  <span className="flex gap-2"><button type="button" aria-label={`Batalkan undangan ${i.email}`} className="btn-icon" onClick={async () => { if (!(await confirmDialog(`Batalkan undangan untuk ${i.email}?`))) return; api.revokeInvite(i.id).then(reload).catch(fail); }}><Trash2 size={15} /></button></span></div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="card flex items-center gap-3 p-5 text-[13px] text-arang-muted"><ShieldCheck size={18} />Peran Anda tidak dapat mengundang anggota baru. Minta Pemilik atau pengelola anggota untuk mengundang.</section>
      )}

      <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex flex-col gap-1"><h2 className="card-title">Batas anggota</h2><span className="text-[13px] text-arang-muted">{limit !== null ? `Paket ini mendukung sampai ${limitText(limit)} anggota.` : 'Paket ini tanpa batas anggota.'}</span></div>
        {can('langganan.manage') && <button type="button" className="btn btn-outline" onClick={async () => setModal('pricing')}>Kelola paket</button>}
      </section>
    </div>
  );
};
