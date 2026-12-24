import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Copy, MessageCircle, Trash2 } from 'lucide-react';

import { useApp } from '../store/AppContext';
import { href } from '../store/router';
import { Avatar, Field, PageHeader, Progress } from '../components/ui';
import { gbText, planOf, usePlanCatalog } from '../lib/plans';

const ROLE_LABEL: Record<string, string> = { owner: 'Pemilik', admin: 'Pengelola', member: 'Anggota', finance: 'Keuangan', viewer: 'Klien' };

const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1).replace('.', ',')} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} MB` : `${(n / 1024 ** 3).toFixed(2).replace('.', ',')} GB`);

export const SettingsPage: React.FC = () => {
  const { workspace, users, me, mode, account, setModal, projects, updateWorkspace, renameMe, updateMyPhone, setMyAvatar, removeMyAvatar, notify, integrations, refreshIntegrations, can } = useApp();
  const plan = workspace.plan.charAt(0).toUpperCase() + workspace.plan.slice(1);
  const isAdmin = can('pengaturan.manage');
  const catalog = usePlanCatalog();
  const storageGb = planOf(catalog, workspace.plan)?.limits.storageGb ?? null;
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
  const fail = (e: unknown) => notify('Gagal', e instanceof Error ? e.message : 'Terjadi kesalahan.');

  return (
    <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
      <PageHeader eyebrow="Workspace" title="Pengaturan" />

      <section className="card flex flex-wrap items-center justify-between gap-4 p-5"><div className="flex flex-col gap-1"><span className="text-[13px] text-arang-muted">Paket saat ini</span><span className="text-xl font-extrabold">{plan}</span>{workspace.planUntil && <span className="text-[13px] text-arang-body">Berlaku sampai {new Date(workspace.planUntil).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} · tidak diperpanjang otomatis</span>}<span className="text-[13px] text-arang-muted">{workspace.name} · {users.length} anggota · {projects.length} proyek</span></div>{can('langganan.manage') && <button type="button" className="btn btn-primary" onClick={() => setModal('pricing')}>Kelola paket</button>}</section>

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
          <span className="text-[13px] text-arang-muted">{account?.email ?? me.email} · {me.roleName ?? ROLE_LABEL[me.role] ?? me.role}</span>
          <button type="button" className="btn btn-outline self-start" disabled={!myName.trim() || myName.trim() === me.name} onClick={() => renameMe(myName).catch(fail)}>Simpan nama</button>
          <Field label="Nomor WhatsApp" htmlFor="my-phone" hint="Dipakai otomasi untuk memberi tahu Anda lewat WhatsApp. Opsional.">
            <input id="my-phone" className="input" inputMode="tel" placeholder="0812xxxxxxxx" value={myPhone} onChange={(e) => setMyPhone(e.target.value)} />
          </Field>
          <button type="button" className="btn btn-outline self-start" disabled={myPhone.trim() === (me.phone ?? '')} onClick={() => updateMyPhone(myPhone)}>Simpan nomor</button>
        </section>
        <section className="card flex flex-col gap-3 p-5"><h2 className="card-title">Workspace</h2>
          <Field label="Nama workspace" htmlFor="ws-name"><input id="ws-name" className="input" value={wsName} disabled={!isAdmin} onChange={(e) => setWsName(e.target.value)} /></Field>
          <span className="text-[13px] text-arang-muted">{isAdmin ? 'Nama tampil di sidebar dan di portal klien.' : 'Peran Anda tidak dapat mengubah pengaturan workspace.'}</span>
          <button type="button" className="btn btn-outline self-start" disabled={!isAdmin || !wsName.trim() || wsName.trim() === workspace.name} onClick={() => { updateWorkspace({ name: wsName.trim() }); notify('Nama workspace diperbarui', undefined, 'success'); }}>Simpan</button>
        </section>
      </div>

      {can('anggota.view') && <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex flex-col gap-1"><h2 className="card-title">Anggota tim</h2><span className="text-[13px] text-arang-muted">{users.length} anggota · peran, undangan, dan akses halaman.</span></div>
        <a className="btn btn-outline" href={href.anggota}>Kelola anggota</a>
      </section>}

      <section className="card flex flex-col gap-2 p-5"><h2 className="card-title">Penyimpanan</h2>
        {mode !== 'server' ? <span className="text-[13px] text-arang-muted">Penghitungan penyimpanan tersedia setelah masuk dengan akun.</span> : !integrations ? <span className="text-[13px] text-arang-muted" role="status">Menghitung…</span> : (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] text-arang-body"><strong>{fmtBytes(integrations.storage.usedBytes)}</strong> terpakai oleh {integrations.storage.files} berkas lampiran{storageGb !== null ? ` dari batas ${gbText(storageGb)} paket ini.` : ' · paket ini tanpa batas penyimpanan.'}</span>
            {storageGb !== null && <Progress value={(integrations.storage.usedBytes / (storageGb * 1024 ** 3)) * 100} h={6} />}
          </div>
        )}
      </section>
      {can('integrasi.view') && <section className="card flex flex-wrap items-center justify-between gap-4 p-5"><div className="flex flex-col gap-1"><h2 className="card-title">Integrasi</h2><span className="text-[13px] text-arang-muted">WhatsApp, ekspor kalender, dan token API.</span></div><a className="btn btn-outline" href={href.integrasi}>Buka Integrasi</a></section>}

    </div>
  );
};
