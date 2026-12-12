import React, { useState } from 'react';
import { Trash2, Zap } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { Field, PageHeader, Pill } from '../components/ui';
import { STATUS, STATUS_ORDER } from '../lib/meta';
import type { AutomationAction, AutomationTrigger, TaskStatus } from '../types';
import { Select } from '../components/Select';
import { confirmDialog } from '../components/Confirm';

const ACTION_LABEL: Record<AutomationAction, string> = {
  notify_assignee: 'kabari penanggung jawab',
  notify_whatsapp: 'kirim pengingat WhatsApp',
  notify_client: 'kabari klien lewat WhatsApp',
  set_priority_high: 'naikkan prioritas ke Tinggi',
};
const isWa = (a: AutomationAction) => a === 'notify_whatsapp' || a === 'notify_client';
const waOff = (integrations: any, t: AutomationTrigger) => !integrations?.whatsapp.configured || t === 'due_soon';
const trigLabel = (t: AutomationTrigger, v?: TaskStatus) => (t === 'status_changed' ? `Status berubah ke ${STATUS[v ?? 'done'].label}` : t === 'task_created' ? 'Tugas dibuat' : 'Tenggat besok');

/** Halaman otomasi: aturan "jika … maka" untuk workspace. */
export const AutomationPage: React.FC = () => {
  const { automations, addAutomation, toggleAutomation, deleteAutomation, integrations, workspace, canManage, setModal } = useApp();
  const [f, setF] = useState({ trigger: 'status_changed' as AutomationTrigger, triggerValue: 'done' as TaskStatus, action: 'notify_assignee' as AutomationAction });

  if (!canManage) {
    return <div className="flex flex-col gap-5 px-4 py-6 sm:px-8"><PageHeader eyebrow="Workspace" title="Otomasi" /><section className="card p-5 text-[13px] text-arang-muted">Hanya pemilik atau admin yang dapat mengatur otomasi.</section></div>;
  }
  if (workspace.plan === 'gratis') {
    return (
      <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
        <PageHeader eyebrow="Workspace" title="Otomasi" />
        <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
          <span className="text-sm text-arang-muted">Otomasi tersedia mulai paket Pro. Upgrade untuk menjalankan aturan otomatis.</span>
          <button type="button" className="btn btn-primary" onClick={() => setModal('pricing')}>Kelola paket</button>
        </section>
      </div>
    );
  }

  const off = waOff(integrations, f.trigger);
  const actions = (Object.keys(ACTION_LABEL) as AutomationAction[]).filter((k) => !isWa(k) || !off);

  return (
    <div className="flex flex-col gap-5 px-4 py-6 sm:px-8">
      <PageHeader eyebrow="Workspace" title="Otomasi">
        <span className="btn btn-outline pointer-events-none"><Zap size={15} />{automations.filter((a) => a.isActive).length} aktif</span>
      </PageHeader>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="card-title">Aturan otomasi</h2>
        <span className="text-[13px] text-arang-muted">Aturan berjalan di server. Aturan WhatsApp dilewati selama WhatsApp belum dikonfigurasi.</span>
        <div className="flex flex-col">
          {automations.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft py-3 first:border-0 first:pt-0">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-bold">{a.name}</span>
                <span className="text-xs text-arang-muted">Jalan {a.runCount} kali{isWa(a.action) && waOff(integrations, a.trigger) ? ' · dilewati selama WhatsApp belum aktif' : ''}</span>
              </div>
              <div className="flex items-center gap-2">
                <Pill bg={a.isActive ? '#E3F3F0' : '#ECEEEA'} fg={a.isActive ? '#0B5F54' : '#3D4750'} className="font-bold">{a.isActive ? 'Aktif' : 'Nonaktif'}</Pill>
                <button type="button" role="switch" aria-checked={a.isActive} aria-label={a.name} onClick={() => toggleAutomation(a.id)} className="relative h-7 w-12 cursor-pointer rounded-full border-0" style={{ background: a.isActive ? '#0B7A6B' : '#C9CEC8' }}><span className="absolute top-1 h-5 w-5 rounded-full bg-white transition-all" style={{ left: a.isActive ? 24 : 4 }} /></button>
                <button type="button" aria-label={`Hapus aturan ${a.name}`} className="btn-icon" onClick={() => confirmDialog(`Hapus aturan "${a.name}"?`).then((ok) => ok && deleteAutomation(a.id))}><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
          {!automations.length && <span className="py-3 text-sm text-arang-muted">Belum ada aturan.</span>}
        </div>
      </section>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="card-title">Aturan baru: jika … maka</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Jika" htmlFor="at"><Select id="at" className="input input-sm" value={f.trigger} onChange={(e) => { const trigger = e.target.value as AutomationTrigger; setF({ ...f, trigger, action: isWa(f.action) && waOff(integrations, trigger) ? 'notify_assignee' : f.action }); }}><option value="status_changed">Status berubah</option><option value="task_created">Tugas dibuat</option><option value="due_soon">Tenggat besok</option></Select></Field>
          <Field label="Ke status" htmlFor="av"><Select id="av" className="input input-sm" disabled={f.trigger !== 'status_changed'} value={f.triggerValue} onChange={(e) => setF({ ...f, triggerValue: e.target.value as TaskStatus })}>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</Select></Field>
          <Field label="Maka" htmlFor="aa"><Select id="aa" className="input input-sm" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value as AutomationAction })}>{actions.map((k) => <option key={k} value={k}>{ACTION_LABEL[k]}</option>)}</Select></Field>
        </div>
        <button
          type="button"
          className="btn btn-primary self-start"
          onClick={() => addAutomation({ name: `${trigLabel(f.trigger, f.triggerValue)} · ${ACTION_LABEL[f.action]}`, trigger: f.trigger, triggerValue: f.trigger === 'status_changed' ? f.triggerValue : undefined, action: f.action })}
        >
          Simpan aturan
        </button>
      </section>
    </div>
  );
};
