import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Copy, MessageCircle, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { href } from '../store/router';
import { Avatar, Field, PageHeader, Pill, Progress } from '../components/ui';
import { gbText, planOf, usePlanCatalog } from '../lib/plans';
import { ApiError, api } from '../lib/api';
import type { ApiInvite, ApiMember, Role } from '../lib/api';

const ROLE_LABEL: Record<string, string> = { owner: 'Pemilik', admin: 'Admin', member: 'Anggota', client: 'Klien', superadmin: 'Superadmin' };
const inviteLink = (t: string) => `${window.location.origin}/${href.gabung(t)}`;

const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1).replace('.', ',')} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} MB` : `${(n / 1024 ** 3).toFixed(2).replace('.', ',')} GB`);

export const SettingsPage: React.FC = () => {
  const { workspace, users, me, mode, account, setModal, projects, updateWorkspace, renameMe, updateMyPhone, setMyAvatar, removeMyAvatar, removeMemberRecord, notify, integrations, refreshIntegrations } = useApp();
  const plan = workspace.plan.charAt(0).toUpperCase() + workspace.plan.slice(1);
  const isAdmin = me.role === 'owner' || me.role === 'admin' || me.role === 'superadmin';
  const catalog = usePlanCatalog();
  const storageGb = planOf(catalog, workspace.plan)?.limits.storageGb ?? null;
  const isOwner = me.role === 'owner' || me.role === 'superadmin';
  const server = mode === 'server';

  const [wsName, setWsName] = useState(workspace.name);
  const [myName, setMyName] = useState(me.name);
  const [myPhone, setMyPhone] = useState(me.phone ?? '');
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState<'upload' | 'remove' | null>(null);
  const [photoErr, setPhotoErr] = useState('');
  const pickPhoto = async (file?: File) => {
    if (!file) return;
    setPhotoErr('');
    setPhotoBusy('upload');
    try { await setMyAvatar(file); } catch (e) { setPhotoErr(e instanceof Error ? e.message : 'Foto gagal diunggah.'); } finally { setPhotoBusy(null); }
  };
  const dropPhoto = async () => {
    if (!window.confirm('Hapus foto profil? Inisial nama akan tampil kembali.')) return;
    setPhotoErr('');
    setPhotoBusy('remove');
    try { await removeMyAvatar(); } catch (e) { setPhotoErr(e instanceof Error ? e.message : 'Foto gagal dihapus.'); } finally { setPhotoBusy(null); }
  };
  useEffect(() => { void refreshIntegrations(); }, [refreshIntegrations]);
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
  const copy = (t: string) => { navigator.clipboard?.writeText(inviteLink(t)); notify('Tautan undangan disalin', undefined, 'success'); };
  const wa = (t: string, to: string) => window.open(`https://wa.me/?text=${encodeURIComponent(`Halo, kamu diundang bergabung ke ${workspace.name} di Rampung. Daftar lewat tautan ini (khusus ${to}): ${inviteLink(t)}`)}`, '_blank', 'noopener');

  return (
    <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
      <PageHeader eyebrow="Workspace" title="Pengaturan" />

      <section className="card flex flex-wrap items-center justify-between gap-4 p-5"><div className="flex flex-col gap-1"><span className="text-[13px] text-arang-muted">Paket saat ini</span><span className="text-xl font-extrabold">{plan}</span>{workspace.planUntil && <span className="text-[13px] text-arang-body">Berlaku sampai {new Date(workspace.planUntil).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} · tidak diperpanjang otomatis</span>}<span className="text-[13px] text-arang-muted">{workspace.name} · {users.length} anggota · {projects.length} proyek</span></div><button type="button" className="btn btn-primary" onClick={() => setModal('pricing')}>Kelola paket</button></section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card flex flex-col gap-3 p-5"><h2 className="card-title">Profil saya</h2>
          <div className="flex items-center gap-4">
            <button type="button" aria-label={me.avatarUrl ? 'Ganti foto profil' : 'Unggah foto profil'} disabled={!server || !!photoBusy} onClick={() => photoInput.current?.click()} className="group relative shrink-0 cursor-pointer rounded-full border-0 bg-transparent p-0 disabled:cursor-default">
              <Avatar userId={me.id} size={72} />
              {server && <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center rounded-full bg-arang/50 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"><Camera size={20} /></span>}
              {photoBusy && <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center rounded-full bg-white/70"><span className="h-6 w-6 animate-spin rounded-full border-2 border-brand border-t-transparent" /></span>}
            </button>
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline btn-sm" disabled={!server || !!photoBusy} onClick={() => photoInput.current?.click()}><Camera size={14} />{photoBusy === 'upload' ? 'Mengunggah…' : me.avatarUrl ? 'Ganti foto' : 'Unggah foto'}</button>
                {me.avatarUrl && <button type="button" className="btn btn-ghost btn-sm" disabled={!!photoBusy} onClick={dropPhoto}>{photoBusy === 'remove' ? 'Menghapus…' : 'Hapus foto'}</button>}
              </div>
              <span className="text-xs text-arang-muted">{server ? 'JPG, PNG, atau WebP. Dipotong persegi otomatis.' : 'Tersedia setelah masuk dengan akun.'}</span>
            </div>
            <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          {photoErr && <span role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger">{photoErr}</span>}
          <Field label="Nama" htmlFor="my-name"><input id="my-name" className="input" value={myName} onChange={(e) => setMyName(e.target.value)} /></Field>
          <span className="text-[13px] text-arang-muted">{account?.email ?? me.email} · {ROLE_LABEL[me.role]}</span>
          <button type="button" className="btn btn-outline self-start" disabled={!myName.trim() || myName.trim() === me.name} onClick={() => renameMe(myName).catch(fail)}>Simpan nama</button>
          <Field label="Nomor WhatsApp" htmlFor="my-phone" hint="Dipakai otomasi untuk memberi tahu Anda lewat WhatsApp. Opsional.">
            <input id="my-phone" className="input" inputMode="tel" placeholder="0812xxxxxxxx" value={myPhone} onChange={(e) => setMyPhone(e.target.value)} />
          </Field>
          <button type="button" className="btn btn-outline self-start" disabled={myPhone.trim() === (me.phone ?? '')} onClick={() => updateMyPhone(myPhone)}>Simpan nomor</button>
        </section>
        <section className="card flex flex-col gap-3 p-5"><h2 className="card-title">Workspace</h2>
          <Field label="Nama workspace" htmlFor="ws-name"><input id="ws-name" className="input" value={wsName} disabled={!isAdmin} onChange={(e) => setWsName(e.target.value)} /></Field>
          <span className="text-[13px] text-arang-muted">{isAdmin ? 'Nama tampil di sidebar dan di portal klien.' : 'Hanya pemilik atau admin yang bisa mengubah.'}</span>
          <button type="button" className="btn btn-outline self-start" disabled={!isAdmin || !wsName.trim() || wsName.trim() === workspace.name} onClick={() => { updateWorkspace({ name: wsName.trim() }); notify('Nama workspace diperbarui', undefined, 'success'); }}>Simpan</button>
        </section>
      </div>

      <section className="card flex flex-col gap-4 p-5"><h2 className="card-title">Anggota tim</h2>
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
                  <><label className="sr-only" htmlFor={`r-${u.id}`}>Peran {u.name}</label><select id={`r-${u.id}`} className="input input-sm w-auto" value={r} onChange={(e) => api.setRole(accId(u.id), e.target.value as 'admin' | 'member').then(() => { notify('Peran diperbarui', undefined, 'success'); reload(); }).catch(fail)}><option value="admin">Admin</option><option value="member">Anggota</option></select></>
                ) : <Pill bg="#ECEEEA" fg="#3D4750" className="font-bold">{ROLE_LABEL[r] ?? r}</Pill>}
                {isAdmin && u.id !== me.id && r !== 'owner' && r !== 'superadmin' && (legacy || real) && (
                  <button type="button" aria-label={`Keluarkan ${u.name}`} className="btn-icon" onClick={() => { if (!window.confirm(`Keluarkan ${u.name} dari workspace?`)) return; (legacy ? Promise.resolve() : api.removeMember(accId(u.id))).then(() => { removeMemberRecord(u.id); notify('Anggota dikeluarkan'); reload(); }).catch(fail); }}><Trash2 size={15} /></button>
                )}
              </div>
            );
          })}
        </div>

        {server && isOwner ? (
          <div className="flex flex-col gap-3 rounded-xl bg-canvas p-4">
            <h3 className="m-0 text-sm font-bold">Undang anggota baru</h3>
            <form onSubmit={sendInvite} className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1"><Field label="Email" htmlFor="inv-email"><input id="inv-email" type="email" required className="input input-sm h-11" placeholder="nama@perusahaan.com" value={email} onChange={(e) => setEmail(e.target.value)} /></Field></div>
              <Field label="Peran" htmlFor="inv-role"><select id="inv-role" className="input input-sm h-11" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'member')}><option value="member">Anggota</option><option value="admin">Admin</option></select></Field>
              <button type="submit" className="btn btn-primary" disabled={busy}>Buat undangan</button>
            </form>
            {fresh && (
              <div className="flex flex-col gap-2 rounded-lg border border-line bg-white p-3 text-sm">
                <span className="font-semibold">Tautan untuk {fresh.email}</span>
                <code className="break-all rounded bg-canvas px-2 py-1 text-xs">{inviteLink(fresh.token)}</code>
                <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-outline btn-sm" onClick={() => copy(fresh.token)}><Copy size={14} />Salin tautan</button><button type="button" className="btn btn-outline btn-sm" onClick={() => wa(fresh.token, fresh.email)}><MessageCircle size={14} />Bagikan lewat WhatsApp</button></div>
                <span className="text-xs text-arang-muted">{fresh.emailed ? `Email undangan sudah dikirim ke ${fresh.email}. ` : 'Email gagal dikirim; bagikan tautan ini secara manual. '}Tautan hanya berlaku untuk email tersebut.</span>
              </div>
            )}
            {invites.length > 0 && (
              <div className="flex flex-col"><span className="mb-1 text-xs font-bold text-arang-muted">UNDANGAN MENUNGGU</span>
                {invites.map((i) => (
                  <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft py-2 text-sm"><span>{i.email} <span className="text-arang-muted">· {ROLE_LABEL[i.role]}</span></span>
                    <span className="flex gap-2"><button type="button" className="btn btn-outline btn-sm" onClick={() => copy(i.token)}><Copy size={14} />Salin</button><button type="button" aria-label={`Batalkan undangan ${i.email}`} className="btn-icon" onClick={() => api.revokeInvite(i.id).then(reload).catch(fail)}><Trash2 size={15} /></button></span></div>
                ))}
              </div>
            )}
          </div>
        ) : server && isAdmin ? (
          <span className="text-[13px] text-arang-muted">Hanya pemilik workspace yang bisa mengundang anggota baru.</span>
        ) : null}
        {!server && <span className="text-[13px] text-arang-muted">Undangan anggota hanya tersedia setelah masuk dengan akun.</span>}
      </section>

      <section className="card flex flex-col gap-2 p-5"><h2 className="card-title">Penyimpanan</h2>
        {mode !== 'server' ? <span className="text-[13px] text-arang-muted">Penghitungan penyimpanan tersedia setelah masuk dengan akun.</span> : !integrations ? <span className="text-[13px] text-arang-muted" role="status">Menghitung…</span> : (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] text-arang-body"><strong>{fmtBytes(integrations.storage.usedBytes)}</strong> terpakai oleh {integrations.storage.files} berkas lampiran{storageGb !== null ? ` dari batas ${gbText(storageGb)} paket ini.` : ' · paket ini tanpa batas penyimpanan.'}</span>
            {storageGb !== null && <Progress value={(integrations.storage.usedBytes / (storageGb * 1024 ** 3)) * 100} h={6} />}
          </div>
        )}
      </section>
      <section className="card flex flex-wrap items-center justify-between gap-4 p-5"><div className="flex flex-col gap-1"><h2 className="card-title">Integrasi</h2><span className="text-[13px] text-arang-muted">WhatsApp, ekspor kalender, dan token API.</span></div><a className="btn btn-outline" href={href.integrasi}>Buka Integrasi</a></section>

    </div>
  );
};
