import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Lock, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { ApiPermission, ApiRole, ApiRoleCatalog } from '../lib/api';
import { Select } from './Select';
import { Pill } from './ui';
import { confirmDialog } from './Confirm';
import toast from 'react-hot-toast';

interface PageGroup {
  key: string;
  label: string;
  view?: ApiPermission;
  manage?: ApiPermission;
  extras: ApiPermission[];
}

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Terjadi kesalahan.');

/**
 * Editor "Peran & akses": daftar peran workspace di kiri, matriks halaman & aksi di kanan.
 * Owner dapat membuat peran kustom, mengubah izin per halaman (Tidak akses / Lihat / Kelola + aksi lanjutan),
 * serta mengembalikan peran bawaan ke pengaturan awal. Peran Pemilik selalu terkunci.
 */
export const RoleAccessEditor: React.FC<{ canEdit: boolean; onChanged?: () => void }> = ({ canEdit, onChanged }) => {
  const [roles, setRoles] = useState<ApiRole[]>([]);
  const [catalog, setCatalog] = useState<ApiRoleCatalog | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [nameDraft, setNameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [reassignTo, setReassignTo] = useState('');

  const selected = roles.find((r) => r.id === selectedId) ?? null;

  const fail = (e: unknown) => {
    const msg = errText(e);
    setError(msg);
    toast.error(msg);
  };

  const load = useCallback(async (pickId?: number | null) => {
    try {
      const [cat, list] = await Promise.all([api.roleCatalog(), api.roles()]);
      setCatalog(cat);
      setRoles(list.roles);
      setSelectedId((cur) => {
        const want = pickId !== undefined ? pickId : cur;
        if (want !== null && list.roles.some((r) => r.id === want)) return want;
        return list.roles.find((r) => r.is_owner)?.id ?? list.roles[0]?.id ?? null;
      });
    } catch (e) {
      fail(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Sinkronkan draf setiap kali peran terpilih / data peran berubah.
  useEffect(() => {
    if (!selected) return;
    setDraft(new Set(selected.permissions));
    setNameDraft(selected.name);
    setDescDraft(selected.description ?? '');
    setDeleting(false);
    setReassignTo('');
  }, [selected?.id, selected?.permissions.join(','), selected?.name, selected?.description]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups: PageGroup[] = useMemo(() => {
    if (!catalog) return [];
    const map = new Map<string, PageGroup>();
    for (const p of catalog.pages) map.set(p.key, { key: p.key, label: p.label, extras: [] });
    for (const perm of catalog.permissions) {
      const g = map.get(perm.page) ?? { key: perm.page, label: perm.pageLabel, extras: [] };
      map.set(perm.page, g);
      if (perm.category === 'view') { if (!g.view) g.view = perm; }
      else if (perm.category === 'manage') g.manage = perm;
      else g.extras.push(perm);
    }
    return [...map.values()];
  }, [catalog]);

  const isOwnerRole = !!selected?.is_owner;
  const disabled = !canEdit || isOwnerRole;

  // Draf awal (untuk deteksi perubahan).
  const initial = useMemo(() => selected ? {
    perms: [...selected.permissions].sort().join(','),
    name: selected.name,
    desc: selected.description ?? '',
  } : null, [selected]);

  const dirty = !!selected && !!initial && (
    [...draft].sort().join(',') !== initial.perms ||
    (!selected.is_system && nameDraft.trim() !== initial.name) ||
    descDraft.trim() !== initial.desc.trim()
  );

  const setPerm = (code: string, on: boolean) => {
    setDraft((prev) => {
      const next = new Set(prev);
      if (on) next.add(code); else next.delete(code);
      return next;
    });
  };

  const setPageState = (g: PageGroup, state: 'none' | 'view' | 'manage') => {
    setDraft((prev) => {
      const next = new Set(prev);
      const all = [g.view?.code, g.manage?.code, ...g.extras.map((e) => e.code)].filter(Boolean) as string[];
      if (state === 'none') {
        for (const c of all) next.delete(c);
      } else if (state === 'view') {
        if (g.view) next.add(g.view.code);
        if (g.manage) next.delete(g.manage.code);
      } else {
        if (g.view) next.add(g.view.code);
        if (g.manage) next.add(g.manage.code);
      }
      // Beranda selalu dapat dibuka agar peran tidak terkunci tanpa halaman awal.
      if (g.key === 'beranda' && g.view) next.add(g.view.code);
      return next;
    });
  };

  const pageState = (g: PageGroup): 'none' | 'view' | 'manage' => {
    if (g.manage && draft.has(g.manage.code)) return 'manage';
    if (g.view && draft.has(g.view.code)) return 'view';
    if (g.manage && draft.has(g.manage.code)) return 'manage';
    return 'none';
  };

  const summaryPages = groups.filter((g) => (g.view && draft.has(g.view.code)) || (g.manage && draft.has(g.manage.code))).map((g) => g.label);

  const save = async () => {
    if (!selected || !initial || !dirty) return;
    setBusy(true); setError('');
    try {
      const body: { name?: string; description?: string | null; permissions: string[] } = {
        permissions: catalog ? catalog.permissions.map((p) => p.code).filter((c) => draft.has(c)) : [...draft],
        description: descDraft.trim() || null,
      };
      if (!selected.is_system) {
        if (!nameDraft.trim()) { setError('Nama peran wajib diisi.'); setBusy(false); return; }
        body.name = nameDraft.trim();
      }
      await api.updateRole(selected.id, body);
      toast.success(`Peran "${selected.name}" diperbarui.`);
      await load(selected.id);
      onChanged?.();
    } catch (e) {
      fail(e);
    } finally { setBusy(false); }
  };

  const duplicate = async () => {
    if (!selected) return;
    setBusy(true); setError('');
    try {
      const r = await api.duplicateRole(selected.id);
      toast.success(`Peran "${r.role.name}" dibuat.`);
      await load(r.role.id);
      onChanged?.();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const reset = async () => {
    if (!selected || !selected.is_system) return;
    if (!(await confirmDialog(`Kembalikan peran "${selected.name}" ke pengaturan bawaan?`))) return;
    setBusy(true); setError('');
    try {
      await api.resetRole(selected.id);
      toast.success(`Peran "${selected.name}" dikembalikan ke bawaan.`);
      await load(selected.id);
      onChanged?.();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const createRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true); setError('');
    try {
      const r = await api.createRole({ name: newName.trim() });
      setNewName('');
      setCreating(false);
      toast.success(`Peran "${r.role.name}" dibuat. Atur izinnya di kanan.`);
      await load(r.role.id);
      onChanged?.();
    } catch (ex) { fail(ex); } finally { setBusy(false); }
  };

  const removeRole = async () => {
    if (!selected || selected.is_system || selected.is_owner) return;
    const used = selected.member_count;
    if (used > 0 && !reassignTo) { setDeleting(true); return; }
    if (!(await confirmDialog(used > 0
      ? `Pindahkan ${used} anggota ke peran lain lalu hapus peran "${selected.name}"?`
      : `Hapus peran "${selected.name}"? Tindakan ini tidak bisa dibatalkan.`))) return;
    setBusy(true); setError('');
    try {
      await api.deleteRole(selected.id, used > 0 ? Number(reassignTo) : undefined);
      toast.success(`Peran "${selected.name}" dihapus.`);
      setDeleting(false);
      await load(null);
      onChanged?.();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  if (loading) {
    return <section className="card p-5 text-sm text-arang-muted">Memuat peran & izin…</section>;
  }
  if (!catalog) {
    return <section className="card p-5 text-sm text-arang-muted">Daftar peran belum dapat dimuat.</section>;
  }

  const otherRoles = roles.filter((r) => r.id !== selected?.id);

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      {/* Daftar peran */}
      <section className="card flex h-fit flex-col gap-2 p-3">
        <div className="flex items-center justify-between px-1.5">
          <h2 className="m-0 text-[13px] font-bold uppercase tracking-wide text-arang-muted">Peran workspace</h2>
          {canEdit && (
            <button type="button" onClick={() => { setCreating((v) => !v); setError(''); }} className="btn btn-ghost btn-sm px-2"><Plus size={14} />Baru</button>
          )}
        </div>
        {creating && canEdit && (
          <form onSubmit={createRole} className="flex flex-col gap-2 rounded-lg bg-canvas p-2.5">
            <label className="sr-only" htmlFor="role-new-name">Nama peran baru</label>
            <input id="role-new-name" className="input input-sm" placeholder="Mis. Staf Lapangan" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
            <div className="flex gap-1.5">
              <button type="submit" className="btn btn-primary btn-sm flex-1" disabled={!newName.trim() || busy}>Buat peran</button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { setCreating(false); setNewName(''); }}>Batal</button>
            </div>
          </form>
        )}
        <div className="flex flex-col gap-0.5">
          {roles.map((r) => {
            const on = r.id === selectedId;
            return (
              <button key={r.id} type="button" onClick={() => { setSelectedId(r.id); setError(''); }} aria-current={on ? 'true' : undefined}
                className={`flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border-0 px-2.5 py-2 text-left transition-colors ${on ? 'bg-brand-soft' : 'bg-transparent hover:bg-canvas'}`}>
                <span className="flex items-center gap-1.5 text-[13.5px] font-bold" style={{ color: on ? '#0B5F54' : '#1F2933' }}>
                  {r.name}
                  {r.is_owner && <Lock size={12} className="shrink-0 text-arang-muted" />}
                </span>
                <span className="text-[11.5px] text-arang-muted">{r.member_count} anggota · {r.is_owner ? 'Akses penuh' : `${r.permissions.length} izin`}</span>
              </button>
            );
          })}
        </div>
        <p className="m-0 px-1.5 text-[11.5px] leading-relaxed text-arang-muted">Peran menentukan halaman dan tindakan yang dapat diakses anggotanya di workspace ini.</p>
      </section>

      {/* Editor peran */}
      {selected && (
        <section className="card flex flex-col gap-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {selected.is_system || !canEdit ? (
                  <h2 className="m-0 text-lg font-extrabold">{selected.name}</h2>
                ) : (
                  <>
                    <label className="sr-only" htmlFor="role-name">Nama peran</label>
                    <input id="role-name" className="input h-9 max-w-[260px] font-bold" maxLength={80} value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} />
                  </>
                )}
                <Pill bg={selected.is_owner ? '#F0EBFB' : selected.is_system ? '#E6EFFA' : '#E3F3F0'} fg={selected.is_owner ? '#5B3AA8' : selected.is_system ? '#1D5FA8' : '#0B5F54'} className="font-bold">
                  {selected.is_owner ? 'Pemilik' : selected.is_system ? 'Bawaan' : 'Kustom'}
                </Pill>
                <span className="text-xs text-arang-muted">Dipakai {selected.member_count} anggota</span>
              </div>
              <label className="sr-only" htmlFor="role-desc">Deskripsi peran</label>
              <input id="role-desc" className="input input-sm max-w-xl" maxLength={255} placeholder="Deskripsi singkat peran (opsional)" disabled={disabled} value={descDraft} onChange={(e) => setDescDraft(e.target.value)} />
              {isOwnerRole && <span className="text-[12.5px] text-arang-muted">Pemilik workspace selalu memiliki seluruh izin dan tidak dapat diubah atau dihapus.</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={duplicate}><Copy size={14} />Duplikat</button>}
              {canEdit && selected.is_system && !selected.is_owner && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={reset}><RotateCcw size={14} />Kembalikan bawaan</button>}
              {canEdit && !selected.is_system && !selected.is_owner && <button type="button" className="btn btn-outline btn-sm text-danger" disabled={busy} onClick={removeRole}><Trash2 size={14} />Hapus</button>}
            </div>
          </div>

          {deleting && !selected.is_system && selected.member_count > 0 && (
            <div className="flex flex-wrap items-end gap-2 rounded-xl border border-[#F3C6C1] bg-[#FFF8F7] p-3">
              <div className="flex min-w-[220px] flex-col gap-1">
                <label className="field-label" htmlFor="role-reassign">Pindahkan {selected.member_count} anggota ke peran</label>
                <Select id="role-reassign" className="input input-sm h-10" value={reassignTo} onChange={(e) => setReassignTo(e.target.value)}>
                  <option value="">Pilih peran pengganti…</option>
                  {otherRoles.map((r) => <option key={r.id} value={String(r.id)}>{r.name}</option>)}
                </Select>
              </div>
              <button type="button" className="btn btn-primary btn-sm" disabled={!reassignTo || busy} onClick={removeRole}>Pindahkan &amp; hapus</button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { setDeleting(false); setReassignTo(''); }}>Batal</button>
            </div>
          )}

          {error && <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger">{error}</div>}

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="m-0 text-[14px] font-bold">Akses halaman</h3>
              <span className="text-[12px] text-arang-muted">Pilih <b>Lihat</b> untuk hanya membaca, <b>Kelola</b> untuk membuat dan mengubah data.</span>
            </div>
            {summaryPages.length > 0
              ? <span className="text-[12.5px] text-arang-body">Peran ini dapat membuka: <b>{summaryPages.join(', ')}</b>.</span>
              : <span className="text-[12.5px] text-arang-muted">Belum ada halaman yang dapat dibuka.</span>}
          </div>

          <div className="flex flex-col divide-y divide-line-soft">
            {groups.map((g) => {
              const st = pageState(g);
              const isHome = g.key === 'beranda';
              const canNone = !isHome;
              const pageLabel = g.label;
              const selectedExtras = g.extras.filter((e) => draft.has(e.code)).length;
              const noAccess = st === 'none';
              return (
                <div key={g.key} className={`flex flex-col gap-2 py-3.5 first:pt-0 ${noAccess ? 'opacity-80' : ''}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-[13.5px] font-bold">{pageLabel}</span>
                      <span className="text-[12px] text-arang-muted">
                        {g.manage ? (st === 'none' ? 'Tidak dapat dibuka' : st === 'view' ? (g.view?.description ?? 'Hanya melihat') : (g.manage.description ?? 'Dapat membuat dan mengubah data')) : (g.view?.description ?? '')}
                      </span>
                    </div>
                    <div role="group" aria-label={`Akses halaman ${pageLabel}`} className="inline-flex overflow-hidden rounded-lg border border-line bg-canvas-seg p-0.5">
                      {g.manage ? (
                        <>
                          <button type="button" disabled={disabled || !canNone} aria-pressed={st === 'none'} onClick={() => setPageState(g, 'none')} className={`min-h-[32px] cursor-pointer rounded-md border-0 px-3 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${st === 'none' ? 'bg-white text-arang shadow-sm' : 'bg-transparent text-arang-muted hover:text-arang'}`}>Tidak akses</button>
                          <button type="button" disabled={disabled} aria-pressed={st === 'view'} onClick={() => setPageState(g, 'view')} className={`min-h-[32px] cursor-pointer rounded-md border-0 px-3 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${st === 'view' ? 'bg-white text-arang shadow-sm' : 'bg-transparent text-arang-muted hover:text-arang'}`}>Lihat</button>
                          <button type="button" disabled={disabled} aria-pressed={st === 'manage'} onClick={() => setPageState(g, 'manage')} className={`min-h-[32px] cursor-pointer rounded-md border-0 px-3 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${st === 'manage' ? 'bg-white text-brand shadow-sm' : 'bg-transparent text-arang-muted hover:text-arang'}`}>Kelola</button>
                        </>
                      ) : (
                        <>
                          {canNone && <button type="button" disabled={disabled} aria-pressed={st === 'none'} onClick={() => setPageState(g, 'none')} className={`min-h-[32px] cursor-pointer rounded-md border-0 px-3 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${st === 'none' ? 'bg-white text-arang shadow-sm' : 'bg-transparent text-arang-muted hover:text-arang'}`}>Tidak akses</button>}
                          <button type="button" disabled={disabled} aria-pressed={st !== 'none'} onClick={() => setPageState(g, 'view')} className={`min-h-[32px] cursor-pointer rounded-md border-0 px-3 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${st !== 'none' ? 'bg-white text-arang shadow-sm' : 'bg-transparent text-arang-muted hover:text-arang'}`}>Lihat</button>
                        </>
                      )}
                    </div>
                  </div>
                  {g.extras.length > 0 && st !== 'none' && (
                    <details className="group rounded-lg border border-line-soft bg-canvas/60 px-3 py-2">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[12.5px] font-semibold text-arang-body">
                        <span>Aksi lanjutan &amp; batasan{selectedExtras ? ` (${selectedExtras} dipilih)` : ''}</span>
                        <span className="text-[11.5px] font-normal text-arang-muted group-open:hidden">Buka</span>
                        <span className="hidden text-[11.5px] font-normal text-arang-muted group-open:inline">Tutup</span>
                      </summary>
                      <div className="mt-2 flex flex-col gap-1.5">
                        {g.extras.map((ex) => {
                          const on = draft.has(ex.code);
                          return (
                            <label key={ex.code} title={ex.description} className="flex cursor-pointer items-start gap-2 text-[12.5px] leading-snug">
                              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" style={{ accentColor: '#0B7A6B' }} checked={on} disabled={disabled} onChange={(e) => setPerm(ex.code, e.target.checked)} />
                              <span className={on ? 'font-semibold text-arang' : 'text-arang-body'}>{ex.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>

          {canEdit && !isOwnerRole && (
            <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-white/95 px-5 py-3 backdrop-blur">
              <span className="text-[12.5px] text-arang-muted">{dirty ? 'Ada perubahan yang belum disimpan.' : 'Semua perubahan tersimpan.'}</span>
              <div className="flex items-center gap-2">
                <button type="button" className="btn btn-outline btn-sm" disabled={!dirty || busy} onClick={() => { if (!selected) return; setDraft(new Set(selected.permissions)); setNameDraft(selected.name); setDescDraft(selected.description ?? ''); setError(''); }}>Batalkan</button>
                <button type="button" className="btn btn-primary btn-sm" disabled={!dirty || busy} onClick={save}>{busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" /> : dirty ? <Save size={14} /> : <Check size={14} />}{busy ? 'Menyimpan…' : 'Simpan perubahan'}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
