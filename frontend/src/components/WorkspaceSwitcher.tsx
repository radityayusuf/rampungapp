import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronsUpDown, LogOut, Plus, Store } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { go, href } from '../store/router';
import { fmtDate } from '../lib/format';
import { Field, Modal } from './ui';

const ROLE: Record<string, string> = { owner: 'Pemilik', admin: 'Pengelola', member: 'Anggota', finance: 'Keuangan', viewer: 'Klien' };
const PLAN: Record<string, string> = { gratis: 'Gratis', pro: 'Pro', bisnis: 'Bisnis', enterprise: 'Enterprise' };
const TILE = ['#0B7A6B', '#1D5FA8', '#6B46C1', '#B4530B', '#0F9D8A', '#9A3F0B'];
const tileColor = (id: number) => TILE[id % TILE.length];
const initials = (name: string) => name.replace(/^workspace\s+/i, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'W';

const Tile: React.FC<{ id: number; name: string; size?: number }> = ({ id, name, size = 28 }) => (
  <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-md font-bold text-white" style={{ width: size, height: size, background: tileColor(id), fontSize: size * 0.4 }}>{initials(name)}</span>
);

/**
 * Pemilih workspace di kaki sidebar (seperti Jira/Slack): daftar workspace yang diikuti, pindah dalam satu klik,
 * buat workspace baru, dan keluar dari workspace yang bukan milik sendiri.
 */
export const WorkspaceSwitcher: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
  const { workspace, account, workspaces, refreshWorkspaces, switchWorkspace, createWorkspace, leaveWorkspace, setModal, me, can } = useApp();
  const canBilling = can('langganan.manage');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | 'leave' | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const plan = PLAN[workspace.plan] ?? workspace.plan;
  const isOwner = me.role === 'owner';
  const currentId = account?.workspace_id ?? 0;

  // Selalu segar saat dibuka (mis. undangan yang baru diterima di tab lain).
  useEffect(() => { if (open) void refreshWorkspaces(); }, [open, refreshWorkspaces]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pick = async (id: number) => {
    if (id === currentId) return setOpen(false);
    setBusy(id);
    const ok = await switchWorkspace(id);
    setBusy(null);
    if (ok) { setOpen(false); onDone?.(); go(href.beranda); }
  };
  const leave = async () => {
    if (!window.confirm(`Keluar dari workspace "${workspace.name}"?\n\nAnda tidak bisa membuka data workspace ini lagi sampai diundang kembali.`)) return;
    setBusy('leave');
    const ok = await leaveWorkspace();
    setBusy(null);
    if (ok) { setOpen(false); onDone?.(); go(href.beranda); }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const ok = await createWorkspace(name);
    if (ok) { setCreating(false); setName(''); setOpen(false); onDone?.(); go(href.beranda); }
  };

  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Workspace: ${workspace.name}. Ganti workspace`} onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-white px-2.5 py-2 text-left shadow-[0_1px_2px_rgba(16,24,40,.04)] hover:border-line-strong">
        <Tile id={currentId} name={workspace.name} />
        <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-bold">{workspace.name}</span><span className="block truncate text-xs text-arang-muted">Paket {plan}{workspace.planUntil ? ` · s.d. ${fmtDate(workspace.planUntil.slice(0, 10))}` : ''}</span></span>
        <ChevronsUpDown size={15} className="shrink-0 text-arang-muted" />
      </button>

      {open && (
        <div role="menu" aria-label="Pilih workspace" className="absolute bottom-full left-0 z-50 mb-2 flex w-full min-w-[248px] flex-col rounded-xl border border-line bg-white p-1.5 shadow-pop">
          <span className="px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-[0.6px] text-arang-muted">Workspace Anda</span>
          <div className="flex max-h-[280px] flex-col overflow-y-auto">
            {workspaces.map((w) => (
              <button key={w.id} type="button" role="menuitemradio" aria-checked={w.id === currentId} disabled={busy !== null} onClick={() => pick(w.id)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left hover:bg-canvas disabled:cursor-wait">
                <Tile id={w.id} name={w.name} size={30} />
                <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-[13.5px] font-semibold text-arang">{w.name}</span><span className="block truncate text-xs text-arang-muted">{w.role_name ?? ROLE[w.role] ?? w.role} · {PLAN[w.plan] ?? w.plan} · {w.members} anggota</span></span>
                {busy === w.id ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" /> : w.id === currentId && <Check size={16} className="shrink-0 text-brand" />}
              </button>
            ))}
          </div>
          <div className="my-1 border-t border-line-soft" />
          <button type="button" role="menuitem" onClick={() => { setOpen(false); setCreating(true); }} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[13.5px] text-arang hover:bg-canvas"><Plus size={15} />Buat workspace baru</button>
          {canBilling && <button type="button" role="menuitem" onClick={() => { setOpen(false); setModal('pricing'); onDone?.(); }} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[13.5px] text-arang hover:bg-canvas"><Store size={15} />Kelola paket workspace ini</button>}
          {!isOwner && <button type="button" role="menuitem" disabled={busy !== null} onClick={leave} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[13.5px] text-danger hover:bg-danger-soft"><LogOut size={15} />{busy === 'leave' ? 'Keluar…' : 'Keluar dari workspace ini'}</button>}
        </div>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} title="Buat workspace baru" footer={<><button type="button" className="btn btn-outline" onClick={() => setCreating(false)}>Batal</button><button type="submit" form="form-ws" className="btn btn-primary" disabled={!name.trim()}>Buat workspace</button></>}>
        <form id="form-ws" onSubmit={submit} className="flex flex-col gap-3">
          <Field label="Nama workspace" htmlFor="ws-new" hint="Misalnya nama perusahaan, klien, atau tim. Anda menjadi pemiliknya dengan paket Gratis."><input id="ws-new" className="input" maxLength={100} placeholder="PT Maju Bersama" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <p className="m-0 text-[13px] text-arang-muted">Workspace Anda yang lain tetap ada; pindah kapan saja lewat menu ini.</p>
        </form>
      </Modal>
    </div>
  );
};
