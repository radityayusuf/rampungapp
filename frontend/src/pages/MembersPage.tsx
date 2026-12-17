import React, { useCallback, useEffect, useState } from 'react';
import { Copy, MessageCircle, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { href } from '../store/router';
import { Avatar, Empty, Field, PageHeader, Pill, Progress } from '../components/ui';
import { limitText, planOf, usePlanCatalog } from '../lib/plans';
import { ApiError, api } from '../lib/api';
import type { ApiInvite, ApiMember, Role } from '../lib/api';
import { Select } from '../components/Select';

import { confirmDialog } from '../components/Confirm';
const ROLE_LABEL: Record<string, string> = { owner: 'Pemilik', admin: 'Admin', member: 'Anggota', client: 'Klien', superadmin: 'Superadmin' };
const inviteLink = (t: string) => `${window.location.origin}/${href.gabung(t)}`;

/** Halaman anggota workspace: daftar tim, peran, dan undangan (khusus pemilik). */
export const MembersPage: React.FC = () => {
  const { workspace, users, me, mode, setModal, removeMemberRecord, notify, canManage } = useApp();
  const server = mode === 'server';
  const isOwner = me.role === 'owner' || me.role === 'superadmin';
  const catalog = usePlanCatalog();
  const limit = planOf(catalog, workspace.plan)?.limits.members ?? null;

  const [members, setMembers] = useState<ApiMember[]>([]);
  const [invites, setInvites] = useState<ApiInvite[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>('member');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ email: string; token: string; emailed: boolean } | null>(null);

  const reload = useCallback(async () => {
    if (!server) return;
    try {
      const [m, i] = await Promise.all([api.members(), isOwner ? api.invites() : Promise.resolve({ invites: [] as ApiInvite[] })]);
      setMembers(m.members);
      setInvites(i.invites);
    } catch { /* tampil kosong jika server tidak terjangkau */ }
  }, [server, isOwner]);
  useEffect(() => { reload(); }, [reload]);

  const fail = (e: unknown) => notify('Gagal', e instanceof ApiError ? e.message : 'Terjadi kesalahan.');
  const roleOf = (userId: string): Role | undefined => members.find((m) => `u${m.id}` === userId)?.role;
  const accId = (userId: string) => (userId.startsWith('u') ? Number(userId.slice(1)) : NaN);

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.invite(email.trim(), role);
      setFresh({ email: r.email, token: r.token, emailed: r.emailed });
      setEmail('');
      reload();
    } catch (ex) { fail(ex); } finally { setBusy(false); }
  };
  const copy = async (t: string) => { navigator.clipboard?.writeText(inviteLink(t)); notify('Tautan undangan disalin', undefined, 'success'); };
  const wa = (t: string, to: string) => window.open(`https://wa.me/?text=${encodeURIComponent(`Halo, kamu diundang bergabung ke ${workspace.name} di Rampung. Daftar lewat tautan ini (khusus ${to}): ${inviteLink(t)}`)}`, '_blank', 'noopener');

  if (!server) {
    return <div className="flex flex-col gap-5 px-4 py-6 sm:px-8"><PageHeader eyebrow="Workspace" title="Anggota" /><Empty title="Butuh akun server" text="Daftar anggota hanya tersedia setelah masuk dengan akun." /></div>;
  }

  return (
    <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
      <PageHeader eyebrow="Workspace" title="Anggota">
        {isOwner && <button type="button" className="btn btn-primary" onClick={async () => document.getElementById('inv-email')?.focus()}><UserPlus size={16} />Undang anggota</button>}
      </PageHeader>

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
          <span className="text-[13px] text-arang-muted">{canManage ? 'Pemilik/admin dapat mengubah peran dan mengeluarkan anggota.' : 'Hanya pemilik dan admin yang dapat mengelola anggota.'}</span>
        </div>
        <div className="flex flex-col">
          {users.map((u) => {
            const r = (u.id === me.id ? me.role : roleOf(u.id)) ?? u.role;
            const legacy = Number.isNaN(accId(u.id)); // catatan anggota lama tanpa akun
            const real = server && !legacy;
            return (
              <div key={u.id} className="flex flex-wrap items-center gap-3 border-t border-line-soft py-3 first:border-0 first:pt-0">
                <Avatar userId={u.id} size={36} />
                <div className="min-w-0 flex-1 text-sm"><div className="font-bold">{u.name}{u.id === me.id && <span className="font-normal text-arang-muted"> (kamu)</span>}</div><div className="truncate text-arang-muted">{u.email || 'tanpa email'}</div></div>
                {legacy && <Pill bg="#FDF3DC" fg="#6B4A00" className="font-bold">Tanpa akun</Pill>}
                {real && isOwner && r !== 'owner' && r !== 'superadmin' ? (
                  <><label className="sr-only" htmlFor={`r-${u.id}`}>Peran {u.name}</label><Select id={`r-${u.id}`} className="input input-sm w-auto" value={r} onChange={(e) => api.setRole(accId(u.id), e.target.value as 'admin' | 'member').then(() => { notify('Peran diperbarui', undefined, 'success'); reload(); }).catch(fail)}><option value="admin">Admin</option><option value="member">Anggota</option></Select></>
                ) : <Pill bg="#ECEEEA" fg="#3D4750" className="font-bold">{ROLE_LABEL[r] ?? r}</Pill>}
                {canManage && u.id !== me.id && r !== 'owner' && r !== 'superadmin' && (legacy || real) && (
                  <button type="button" aria-label={`Keluarkan ${u.name}`} className="btn-icon" onClick={async () => { if (!(await confirmDialog(`Keluarkan ${u.name} dari workspace?`))) return; (legacy ? Promise.resolve() : api.removeMember(accId(u.id))).then(() => { removeMemberRecord(u.id); notify('Anggota dikeluarkan'); reload(); }).catch(fail); }}><Trash2 size={15} /></button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {isOwner ? (
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="card-title">Undang anggota baru</h2>
          <span className="text-[13px] text-arang-muted">Undangan berupa tautan khusus email. Orang yang diundang mendaftar lewat tautan tersebut, lalu otomatis bergabung.</span>
          <form onSubmit={sendInvite} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1"><Field label="Email" htmlFor="inv-email"><input id="inv-email" type="email" required className="input input-sm h-11" placeholder="nama@perusahaan.com" value={email} onChange={(e) => setEmail(e.target.value)} /></Field></div>
            <Field label="Peran" htmlFor="inv-role"><Select id="inv-role" className="input input-sm h-11" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'member')}><option value="member">Anggota</option><option value="admin">Admin</option></Select></Field>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Membuat…' : 'Buat undangan'}</button>
          </form>
          {fresh && (
            <div className="flex flex-col gap-2 rounded-lg border border-line bg-white p-3 text-sm">
              <span className="font-semibold">Tautan untuk {fresh.email}</span>
              <code className="break-all rounded bg-canvas px-2 py-1 text-xs">{inviteLink(fresh.token)}</code>
              <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-outline btn-sm" onClick={async () => copy(fresh.token)}><Copy size={14} />Salin tautan</button><button type="button" className="btn btn-outline btn-sm" onClick={async () => wa(fresh.token, fresh.email)}><MessageCircle size={14} />Bagikan lewat WhatsApp</button></div>
              <span className="text-xs text-arang-muted">{fresh.emailed ? `Email undangan sudah dikirim ke ${fresh.email}. ` : 'Email gagal dikirim; bagikan tautan ini secara manual. '}Tautan hanya berlaku untuk email tersebut.</span>
            </div>
          )}
          {invites.length > 0 && (
            <div className="flex flex-col"><span className="mb-1 text-xs font-bold text-arang-muted">UNDANGAN MENUNGGU</span>
              {invites.map((i) => (
                <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft py-2 text-sm"><span>{i.email} <span className="text-arang-muted">· {ROLE_LABEL[i.role]}</span></span>
                  <span className="flex gap-2"><button type="button" className="btn btn-outline btn-sm" onClick={async () => copy(i.token)}><Copy size={14} />Salin</button><button type="button" aria-label={`Batalkan undangan ${i.email}`} className="btn-icon" onClick={async () => { if (!(await confirmDialog(`Batalkan undangan untuk ${i.email}?`))) return; api.revokeInvite(i.id).then(reload).catch(fail); }}><Trash2 size={15} /></button></span></div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="card flex items-center gap-3 p-5 text-[13px] text-arang-muted"><ShieldCheck size={18} />Hanya pemilik workspace yang bisa mengundang anggota baru.</section>
      )}

      <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex flex-col gap-1"><h2 className="card-title">Batas anggota</h2><span className="text-[13px] text-arang-muted">{limit !== null ? `Paket ini mendukung sampai ${limitText(limit)} anggota.` : 'Paket ini tanpa batas anggota.'}</span></div>
        <button type="button" className="btn btn-outline" onClick={async () => setModal('pricing')}>Kelola paket</button>
      </section>
    </div>
  );
};
