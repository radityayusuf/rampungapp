import React, { useState } from 'react';
import { Check, FolderPlus, Pencil, Trash2, X } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { Field, PageHeader, Pill } from '../components/ui';

import { confirmDialog } from '../components/Confirm';
/** Kelola grup proyek (space) yang tampil di sidebar. */
export const SpacesPage: React.FC = () => {
  const { spaces, projects, can, createSpace, updateSpace, deleteSpace } = useApp();
  const canManage = can('proyek.manage');
  const canDelete = can('proyek.delete');
  const [name, setName] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    createSpace(name.trim());
    setName('');
  };

  return (
    <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
      <PageHeader eyebrow="Workspace" title="Space">
        <span className="btn btn-outline pointer-events-none">{spaces.length} space</span>
      </PageHeader>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="card-title">Grup proyek</h2>
        <span className="text-[13px] text-arang-muted">Space mengelompokkan proyek di sidebar. Menghapus space tidak menghapus proyeknya; proyek pindah ke grup “Lainnya”.</span>
        {canManage ? (
          <form onSubmit={add} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[240px] flex-1"><Field label="Nama space baru" htmlFor="sp-name"><input id="sp-name" className="input input-sm h-11" maxLength={150} required placeholder="Contoh: Klien Retail" value={name} onChange={(e) => setName(e.target.value)} /></Field></div>
            <button type="submit" className="btn btn-primary" disabled={!name.trim()}><FolderPlus size={15} />Tambah space</button>
          </form>
        ) : <span className="text-[13px] text-arang-muted">Peran Anda tidak memiliki izin mengelola space.</span>}
      </section>

      <section className="card flex flex-col p-5">
        <div className="flex flex-col">
          {!spaces.length && <span className="py-3 text-sm text-arang-muted">Belum ada space. Proyek baru otomatis masuk ke grup Lainnya.</span>}
          {spaces.map((s) => {
            const count = projects.filter((p) => p.spaceId === s.id).length;
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-3 border-t border-line-soft py-3 first:border-0 first:pt-0">
                {editId === s.id ? (
                  <>
                    <input aria-label={`Nama space ${s.name}`} className="input input-sm min-w-[180px] max-w-[320px]" maxLength={150} value={editName} onChange={(e) => setEditName(e.target.value)} />
                    <span className="flex gap-1">
                      <button type="button" aria-label="Simpan space" className="btn-icon" disabled={!editName.trim()} onClick={async () => { updateSpace(s.id, { name: editName.trim() }); setEditId(null); }}><Check size={15} /></button>
                      <button type="button" aria-label="Batal" className="btn-icon" onClick={async () => setEditId(null)}><X size={15} /></button>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 text-sm font-bold">{s.name}</span>
                    <Pill bg="#ECEEEA" fg="#3D4750" className="font-bold">{count} proyek</Pill>
                    {canManage && <span className="flex gap-1">
                      <button type="button" aria-label={`Ubah space ${s.name}`} className="btn-icon" onClick={async () => { setEditId(s.id); setEditName(s.name); }}><Pencil size={14} /></button>
                      {canDelete && <button type="button" aria-label={`Hapus space ${s.name}`} className="btn-icon hover:text-danger" onClick={async () => await confirmDialog(`Hapus space "${s.name}"? ${count ? `${count} proyek akan pindah ke grup Lainnya.` : ''}`) && deleteSpace(s.id)}><Trash2 size={14} /></button>}
                    </span>}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
