import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { go, href } from '../store/router';
import { api } from '../lib/api';
import { errMsg } from '../lib/format';
import { Logo } from '../components/ui';

const ROLE: Record<string, string> = { admin: 'Pengelola', member: 'Anggota' };

/** Undangan dibuka oleh akun yang sudah masuk: terima untuk bergabung tanpa kehilangan workspace lain. */
export const JoinPage: React.FC<{ token: string }> = ({ token }) => {
  const { account, workspaces, acceptInvite, switchWorkspace, logout } = useApp();
  const [inv, setInv] = useState<{ email: string; role: string; role_name?: string; workspace_name: string; project_name?: string | null; project_role_name?: string | null } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.inviteInfo(token).then(setInv).catch((e) => setErr(errMsg(e, 'Undangan tidak valid atau sudah dipakai.')));
  }, [token]);

  const mine = !!inv && !!account && inv.email.toLowerCase() === account.email.toLowerCase();
  const accept = async () => {
    setBusy(true);
    setErr('');
    try {
      await acceptInvite(token);
      go(href.beranda);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const otherAccount = () => {
    logout();
    go(href.gabung(token));
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-5 py-12">
      <div className="flex w-full max-w-[440px] flex-col gap-6">
        <a href={href.beranda} className="self-center" aria-label="Rampung — beranda"><Logo size={30} /></a>
        <div className="card flex flex-col gap-5 p-7 sm:p-9">
          {!inv && !err && <p role="status" className="m-0 text-center text-sm text-arang-muted">Memeriksa undangan…</p>}
          {!inv && err && (
            <>
              <h1 className="m-0 text-[22px] font-extrabold">Undangan tidak bisa dipakai</h1>
              <p className="m-0 text-[15px] text-arang-body">{err}</p>
              <p className="m-0 text-[13.5px] text-arang-muted">Mungkin undangan sudah diterima, dibatalkan, atau diganti dengan undangan baru. Minta tautan baru ke pengundang bila perlu.</p>
              <button type="button" className="btn btn-primary self-start" onClick={() => go(href.beranda)}>Ke beranda</button>
            </>
          )}
          {inv && (
            <>
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-soft text-brand"><Users size={22} /></span>
              <div className="flex flex-col gap-2">
                <h1 className="m-0 text-[24px] font-extrabold leading-tight tracking-[-0.02em]">Gabung ke {inv.workspace_name}</h1>
                <p className="m-0 text-[15px] text-arang-body">Anda diundang sebagai <strong>{inv.role_name ?? ROLE[inv.role] ?? inv.role}</strong>.</p>
                {inv.project_name && (
                  <p className="m-0 text-[14px] text-arang-muted">Proyek: <strong>{inv.project_name}</strong>{inv.project_role_name ? ` · ${inv.project_role_name}` : ''}</p>
                )}
              </div>
              {mine ? (
                <>
                  <p className="m-0 rounded-xl bg-canvas p-3.5 text-[13.5px] leading-relaxed text-arang-body">
                    Masuk sebagai <strong>{account?.email}</strong>. {workspaces.length > 0 && <>Workspace Anda yang lain ({workspaces.map((w) => w.name).join(', ')}) tetap ada; pindah kapan saja lewat menu workspace di sidebar.</>}
                  </p>
                  {err && <span role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13.5px] font-semibold text-danger">{err}</span>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={accept}>{busy ? 'Bergabung…' : 'Terima undangan'}</button>
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => go(href.beranda)}>Nanti saja</button>
                  </div>
                </>
              ) : (
                <>
                  <p role="alert" className="m-0 rounded-xl bg-kunyit-soft p-3.5 text-[13.5px] leading-relaxed" style={{ color: '#6B4A00' }}>
                    Undangan ini untuk <strong>{inv.email}</strong>, sedangkan Anda masuk sebagai <strong>{account?.email}</strong>.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-primary" onClick={otherAccount}>Keluar & masuk dengan {inv.email}</button>
                    <button type="button" className="btn btn-outline" onClick={() => { const w = workspaces.find((x) => x.current); if (w) void switchWorkspace(w.id); go(href.beranda); }}>Kembali</button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
