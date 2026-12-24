import React from 'react';
import { Trash2, Zap } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { PageHeader, Pill } from '../components/ui';
import { AutomationForm } from '../components/AutomationForm';
import { ISSUE_TYPE, PRIORITY, automationActionText, automationTriggerText } from '../lib/meta';
import { confirmDialog } from '../components/Confirm';
import type { AutomationRule } from '../types';

const isWa = (a: string) => a === 'notify_whatsapp' || a === 'notify_client';
const waOff = (integrations: any, t: string) => !integrations?.whatsapp.configured || t === 'due_soon';

/** Halaman otomasi: aturan "jika … maka" untuk workspace. */
export const AutomationPage: React.FC = () => {
  const { automations, toggleAutomation, deleteAutomation, integrations, workspace, can, setModal, projects } = useApp();
  const canManage = can('otomasi.manage');

  if (!canManage) {
    return <div className="flex flex-col gap-5 px-4 py-6 sm:px-8"><PageHeader eyebrow="Workspace" title="Otomasi" /><section className="card p-5 text-[13px] text-arang-muted">Peran Anda tidak memiliki izin mengatur otomasi.</section></div>;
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

  const projectName = (id?: string) => projects.find((p) => p.id === id)?.name;
  const conditionText = (a: AutomationRule): string => {
    const parts: string[] = [];
    if (a.projectId) parts.push(`proyek ${projectName(a.projectId) ?? 'tertentu'}`);
    if (a.condition?.projectId) parts.push(`proyek ${projectName(a.condition.projectId) ?? 'tertentu'}`);
    if (a.condition?.priority) parts.push(`prioritas ${PRIORITY[a.condition.priority].label}`);
    if (a.condition?.type) parts.push(`jenis ${ISSUE_TYPE[a.condition.type].label}`);
    return parts.length ? ` · syarat: ${parts.join(', ')}` : '';
  };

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
                <span className="text-xs text-arang-muted">
                  {automationTriggerText(a.trigger, a.triggerValue)} → {automationActionText(a.action, a.actionValue)}
                  {conditionText(a)} · jalan {a.runCount} kali
                  {isWa(a.action) && waOff(integrations, a.trigger) ? ' · dilewati selama WhatsApp belum aktif' : ''}
                </span>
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
        <AutomationForm />
      </section>
    </div>
  );
};
