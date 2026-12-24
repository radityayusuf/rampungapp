import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Mail, MessageCircle, Pencil, Play, Plus, Square, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { go, href } from '../store/router';
import type { Client, Deal, DealStage, Project, TimeEntry } from '../types';
import { Avatar, Empty, Field, Modal, PageHeader, Pill, Progress, Segmented, Stat } from '../components/ui';
import { DEAL_STAGES, TONE } from '../lib/meta';
import { ApiError, api } from '../lib/api';
import type { ApiEmployee } from '../lib/api';
import { HARI, randomToken, addDays, diffDays, exportCsv, fmtClock, fmtDate, fmtDayDate, fmtDuration, parseISODate, pct, relDay, rupiah, rupiahJt, todayISO } from '../lib/format';
import { Select } from '../components/Select';

import { confirmDialog } from '../components/Confirm';
const shell = 'flex flex-col gap-5 px-4 py-6 sm:px-8';

const Locked: React.FC<{ name: string }> = ({ name }) => {
  const { setModal } = useApp();
  return (
    <div className={shell}><Empty title={`Modul ${name} belum aktif`} text="Aktifkan lewat Toko modul. Modul bisnis hanya muncul saat dibutuhkan."><button type="button" className="btn btn-primary mt-2" onClick={async () => setModal('modules')}>Buka Toko modul</button></Empty></div>
  );
};

/** Nama proyek sebuah catatan; proyek yang sudah dihapus tetap diberi keterangan. */
/** Buat ghost drag bersih berisi kartu saja (kloning) untuk preview drag yang konsisten. */
function makeDragGhost(el: HTMLElement): HTMLElement {
  const rect = el.getBoundingClientRect();
  const clone = el.cloneNode(true) as HTMLElement;
  clone.setAttribute('data-drag-ghost', '');
  clone.style.position = 'fixed';
  clone.style.top = '-10000px';
  clone.style.left = '-10000px';
  clone.style.width = `${rect.width}px`;
  clone.style.pointerEvents = 'none';
  clone.style.opacity = '0.95';
  clone.style.transform = 'rotate(1.5deg)';
  document.body.appendChild(clone);
  return clone;
}

const projectLabel = (projects: Project[], id?: string) => (id ? projects.find((p) => p.id === id)?.shortName ?? 'Proyek dihapus' : '');

const csv = (name: string, rows: (string | number | boolean | null | undefined)[][]) => exportCsv(name, rows);

/* ---------------- Time Tracking ---------------- */
export const TimePage: React.FC = () => {
  const { workspace, timeEntries, tasks, projects, user, me, timer, timerSeconds, startTimer, stopTimer, addTimeEntry, canEditTime, updateTimeEntry, deleteTimeEntry, updateWorkspace, setModal, can } = useApp();
  const canManage = can('waktu.manage_rates');
  const canWriteTime = can('waktu.manage');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TimeEntry | null>(null);
  const [limit, setLimit] = useState(15);
  const blank = () => ({ taskId: '', hours: '1', minutes: '0', billable: true, date: todayISO() });
  const [f, setF] = useState(blank);
  const openNew = async () => { setEditing(null); setF(blank()); setOpen(true); };
  const openEdit = (e: TimeEntry) => {
    setEditing(e);
    setF({ taskId: e.taskId ?? '', hours: String(Math.floor(e.durationSeconds / 3600)), minutes: String(Math.round((e.durationSeconds % 3600) / 60)), billable: e.isBillable, date: e.date });
    setOpen(true);
  };
  const today = todayISO();
  const monday = addDays(today, -((parseISODate(today).getDay() + 6) % 7));
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = addDays(monday, i); return { d, label: HARI[parseISODate(d).getDay()], sec: timeEntries.filter((e) => e.date === d).reduce((s, e) => s + e.durationSeconds, 0) + (timer && d === today ? timerSeconds : 0) }; }), [timeEntries, monday, timer, timerSeconds, today]);
  const weekEntries = timeEntries.filter((e) => e.date >= monday && e.date <= addDays(monday, 6));
  const total = week.reduce((s, d) => s + d.sec, 0);
  const bill = weekEntries.filter((e) => e.isBillable).reduce((s, e) => s + e.durationSeconds, 0);
  const rate = workspace.hourlyRate;
  const running = timer ? tasks.find((t) => t.id === timer.taskId) : null;
  const maxSec = Math.max(8 * 3600, ...week.map((d) => d.sec));
  if (!workspace.enabledModules.timeTracking) return <Locked name="Time Tracking" />;
  if (!can('waktu.view')) return <div className={shell}><Empty title="Akses terbatas" text="Peran Anda tidak memiliki izin melihat Time Tracking." /></div>;

  const save = () => {
    const t = tasks.find((x) => x.id === f.taskId);
    const sec = Math.round(Number(f.hours) * 3600 + Number(f.minutes) * 60);
    if (!(sec > 0) || !f.date) return;
    if (editing) {
      // Durasi yang tidak disentuh tetap persis (formulir hanya menampilkan sampai menit).
      const same = sec === Math.floor(editing.durationSeconds / 3600) * 3600 + Math.round((editing.durationSeconds % 3600) / 60) * 60;
      updateTimeEntry(editing.id, { ...(t ? { taskId: t.id, taskTitle: t.title, projectId: t.projectId } : {}), date: f.date, durationSeconds: same ? editing.durationSeconds : sec, isBillable: f.billable });
      setOpen(false);
      return;
    }
    if (!t) return;
    addTimeEntry({ taskId: t.id, taskTitle: t.title, projectId: t.projectId, userId: me.id, date: f.date, durationSeconds: sec, isBillable: f.billable });
    setOpen(false);
  };

  return (
    <div className={shell}>
      <PageHeader eyebrow="Modul Bisnis" title="Time Tracking">
        <span className="btn btn-outline pointer-events-none">{fmtDate(monday)} – {fmtDate(addDays(monday, 6))}</span>
        <button type="button" className="btn btn-outline" onClick={async () => csv('timesheet.csv', [['Tanggal', 'Tugas', 'Proyek', 'Anggota', 'Durasi (jam)', 'Billable'], ...weekEntries.map((e) => [e.date, e.taskTitle, projectLabel(projects, e.projectId), user(e.userId).shortName, (e.durationSeconds / 3600).toFixed(2), e.isBillable ? 'Ya' : 'Tidak'])])}><Download size={15} />Ekspor timesheet</button>
        {canWriteTime && <button type="button" className="btn btn-primary" onClick={openNew}><Plus size={16} />Catat manual</button>}
      </PageHeader>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-arang p-5 text-white" style={{ color: '#fff' }}>
        <div className="flex items-center gap-3.5"><span className="h-3 w-3 rounded-full" style={{ background: running ? '#F2B33D' : '#5B6670' }} /><div className="flex flex-col gap-0.5"><span className="text-[13px]" style={{ color: '#C9D1D6' }}>{running ? 'Sedang berjalan' : 'Tidak ada timer aktif'}</span><span className="text-base font-bold">{running ? `${running.title} · ${projects.find((p) => p.id === running.projectId)?.shortName}` : 'Mulai dari tugas mana pun'}</span></div></div>
        {running ? <div className="flex items-center gap-4"><span className="tabular text-[34px] font-extrabold tracking-wide">{fmtClock(timerSeconds)}</span><button type="button" className="btn btn-kunyit" onClick={stopTimer}><Square size={14} />Hentikan</button></div>
          : canWriteTime ? <div className="flex items-center gap-2"><label htmlFor="mulai" className="sr-only">Pilih tugas</label><Select id="mulai" className="input input-sm h-11 w-[240px]" value="" onChange={(e) => e.target.value && startTimer(e.target.value)}><option value="">Pilih tugas untuk mulai timer...</option>{tasks.filter((t) => t.status !== 'done' && t.assigneeId === me.id).map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</Select><Play size={18} color="#F2B33D" /></div> : <span className="text-[13px]" style={{ color: '#C9D1D6' }}>Peran Anda hanya dapat melihat catatan waktu.</span>}
      </section>

      <div className="flex flex-wrap items-stretch gap-4">
        <section className="card flex min-w-0 flex-[2_1_420px] flex-col gap-4 p-5">
          <div className="flex items-baseline justify-between"><h2 className="card-title">Jam kerja minggu ini</h2><span className="text-[13px] text-arang-muted">Target 40 j</span></div>
          <div className="flex h-[190px] items-end gap-3.5">
            {week.map((d) => (
              <div key={d.d} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <span className="text-xs font-bold text-arang-body">{d.sec ? `${Math.round((d.sec / 3600) * 10) / 10} j` : '–'}</span>
                <div className="w-full max-w-[48px] rounded-t-md" style={{ height: Math.max(3, (d.sec / maxSec) * 130), background: d.d === today ? '#F2B33D' : '#0F9D8A' }} />
                <span className="text-xs text-arang-muted">{d.label}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="grid min-w-0 flex-[1_1_260px] grid-cols-2 gap-3">
          <Stat label="Total" value={<span className="text-2xl">{fmtDuration(total)}</span>} />
          <Stat label="Billable" value={<span className="text-2xl">{fmtDuration(bill)}</span>} tone="#0B7A6B" />
          <div className="card flex flex-col gap-1.5 p-4"><label htmlFor="tarif" className="text-[13px] text-arang-muted">Tarif per jam</label><input id="tarif" type="number" min={0} step={5000} className="input input-sm" placeholder="Rp / jam" disabled={!canManage} title={canManage ? undefined : 'Peran Anda tidak dapat mengatur tarif'} value={rate || ''} onChange={(e) => updateWorkspace({ hourlyRate: Number(e.target.value) })} /></div>
          <div className="card flex flex-col gap-1 p-4"><span className="text-[13px] text-arang-muted">Siap ditagih</span><span className="text-lg font-extrabold">{rate ? rupiah((bill / 3600) * rate) : '–'}</span>{!can('keuangan.view') ? null : workspace.enabledModules.finance ? <a href={href.keuangan} className="text-sm font-bold">Buka Keuangan →</a> : can('modul.manage') ? <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-left text-sm font-bold text-brand" onClick={async () => setModal('modules')}>Aktifkan Keuangan</button> : null}</div>
        </section>
      </div>

      <section className="card overflow-x-auto">
        <div className="border-b border-line-soft px-5 py-4"><h2 className="card-title">Timesheet</h2></div>
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead><tr className="text-left text-xs text-arang-muted">{['Tanggal', 'Tugas', 'Proyek', 'Anggota', 'Durasi', 'Billable', ''].map((h) => <th key={h} className="px-3 py-2.5 font-semibold first:pl-5">{h || <span className="sr-only">Aksi</span>}</th>)}</tr></thead>
          <tbody>{!timeEntries.length && <tr className="border-t border-line-soft"><td colSpan={7} className="px-5 py-6 text-center text-arang-muted">Belum ada catatan waktu.</td></tr>}{[...timeEntries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit).map((e) => (
            <tr key={e.id} className="border-t border-line-soft"><td className="py-3 pl-5 pr-3 text-arang-muted">{fmtDayDate(e.date)}</td><td className="px-3 py-3 font-semibold">{e.taskTitle}</td><td className="px-3 py-3 text-arang-body">{projectLabel(projects, e.projectId)}</td><td className="px-3 py-3">{user(e.userId).shortName}</td><td className="tabular px-3 py-3 font-bold">{fmtDuration(e.durationSeconds)}</td><td className="px-3 py-3">{e.isBillable ? <Pill bg="#E3F3F0" fg="#0B5F54" className="font-bold">Ya</Pill> : <Pill bg="#ECEEEA" fg="#3D4750" className="font-bold">Tidak</Pill>}</td>
              <td className="px-3 py-2">{canEditTime(e) && <span className="flex justify-end gap-0.5"><button type="button" aria-label={`Ubah catatan ${e.taskTitle}`} title="Ubah" className="btn-icon border-0" onClick={async () => openEdit(e)}><Pencil size={14} /></button><button type="button" aria-label={`Hapus catatan ${e.taskTitle}`} title="Hapus" className="btn-icon border-0 hover:text-danger" onClick={async () => await confirmDialog(`Hapus catatan ${fmtDuration(e.durationSeconds)} untuk "${e.taskTitle}"?`) && deleteTimeEntry(e.id)}><Trash2 size={14} /></button></span>}</td></tr>
          ))}</tbody>
        </table>
        {timeEntries.length > limit && <button type="button" className="btn btn-ghost btn-sm m-3" onClick={async () => setLimit(limit + 30)}>Tampilkan lebih banyak ({timeEntries.length - limit})</button>}
      </section>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'Ubah catatan waktu' : 'Catat waktu manual'} footer={<><button type="button" className="btn btn-outline" onClick={async () => setOpen(false)}>Batal</button><button type="button" className="btn btn-primary" disabled={(!f.taskId && !editing) || !f.date || !(Number(f.hours) * 60 + Number(f.minutes) > 0)} onClick={save}>Simpan</button></>}>
        <div className="flex flex-col gap-4">
          <Field label="Tugas" htmlFor="mt"><Select id="mt" className="input" value={f.taskId} onChange={(e) => setF({ ...f, taskId: e.target.value })}><option value="">Pilih tugas...</option>{editing && f.taskId && !tasks.some((t) => t.id === f.taskId) && <option value={f.taskId}>{editing.taskTitle} (tugas dihapus)</option>}{tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</Select></Field>
          <div className="grid grid-cols-3 gap-3"><Field label="Tanggal" htmlFor="md"><input id="md" type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field><Field label="Jam" htmlFor="mh"><input id="mh" type="number" min={0} className="input" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field><Field label="Menit" htmlFor="mm"><input id="mm" type="number" min={0} max={59} className="input" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Field></div>
          <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={f.billable} onChange={(e) => setF({ ...f, billable: e.target.checked })} style={{ accentColor: '#0B7A6B' }} className="h-[18px] w-[18px]" />Billable (bisa ditagihkan ke klien)</label>
        </div>
      </Modal>
    </div>
  );
};

/* ---------------- CRM ---------------- */
export const CrmPage: React.FC<{ tab: 'pipeline' | 'klien' | 'portal' }> = ({ tab }) => {
  const { workspace, deals, clients, projects, tasks, moveDeal, createDeal, addClient, updateClient, deleteClient, updateDeal, deleteDeal, notify, mode, updateProject, can } = useApp();
  const canCrmManage = can('crm.manage');
  const canPortal = can('proyek.portal_manage');
  const [open, setOpen] = useState(false);
  const [clientModal, setClientModal] = useState(false);
  const [editClient, setEditClient] = useState<Client | null>(null);
  const [editDeal, setEditDeal] = useState<Deal | null>(null);
  const [showLost, setShowLost] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [f, setF] = useState({ clientId: '', company: '', contact: '', need: '', value: '', stage: 'prospect' as DealStage });
  const [cf, setCf] = useState({ company: '', contact: '', email: '', phone: '', status: 'lead' as 'lead' | 'active' | 'past' });
  // Proyek yang portalnya sudah aktif tetapi belum punya token (data lama) diberi token.
  useEffect(() => {
    if (!canPortal) return; // portal klien hanya diatur peran dengan izin portal
    projects.forEach((p) => { if (p.clientPortalEnabled && !p.portalToken) updateProject(p.id, { portalToken: randomToken() }); });
  }, [projects, updateProject, canPortal]);
  if (!workspace.enabledModules.crm) return <Locked name="CRM Klien" />;
  if (!can('crm.view')) return <div className={shell}><Empty title="Akses terbatas" text="Peran Anda tidak memiliki izin melihat CRM." /></div>;
  const cl = (id: string) => clients.find((c) => c.id === id);
  const openClient = async (c: Client | null) => {
    setEditClient(c);
    setCf(c ? { company: c.company, contact: c.contact, email: c.email, phone: c.phone, status: c.status } : { company: '', contact: '', email: '', phone: '', status: 'lead' });
    setClientModal(true);
  };
  const saveClient = () => {
    if (!cf.company.trim()) return;
    if (editClient) updateClient(editClient.id, { ...cf, company: cf.company.trim() });
    else addClient({ ...cf, company: cf.company.trim() });
    setClientModal(false);
  };
  const removeClient = async (c: Client) => {
    const n = deals.filter((d) => d.clientId === c.id).length;
    const np = projects.filter((p) => p.clientId === c.id).length;
    const also = [n && `${n} deal ikut terhapus`, np && `${np} proyek tetap ada, tetapi tidak lagi terhubung dan portal kliennya mati`].filter(Boolean).map((x) => `\n• ${x}`).join('');
    if (await confirmDialog(`Hapus klien "${c.company}"?${also}\n\nTindakan ini tidak bisa dibatalkan.`)) deleteClient(c.id);
  };
  const lostDeals = deals.filter((d) => d.stage === 'lost');
  const stages = showLost ? [...DEAL_STAGES, { key: 'lost' as const, label: 'Kalah' }] : DEAL_STAGES;
  const stageOf = (s: DealStage) => deals.filter((d) => d.stage === s);
  const sum = (ds: typeof deals) => ds.reduce((a, d) => a + d.value, 0);
  const openDeals = deals.filter((d) => d.stage !== 'won' && d.stage !== 'lost');
  const won30 = deals.filter((d) => d.stage === 'won' && d.closedAt && diffDays(d.closedAt.slice(0, 10), todayISO()) <= 30);
  const closed90 = deals.filter((d) => (d.stage === 'won' || d.stage === 'lost') && d.closedAt && diffDays(d.closedAt.slice(0, 10), todayISO()) <= 90);
  const rate = pct(closed90.filter((d) => d.stage === 'won').length, closed90.length);

  const submit = async () => {
    const value = Number(f.value) * 1_000_000;
    if (!f.need.trim() || value <= 0) return;
    if (f.clientId === 'new') {
      if (!f.company.trim()) return;
      createDeal({ clientId: '', need: f.need, value, stage: f.stage, nextAction: 'Hubungi klien', urgent: false }, { company: f.company, contact: f.contact || '-', email: '', phone: '', status: 'lead' });
    } else if (f.clientId) createDeal({ clientId: f.clientId, need: f.need, value, stage: f.stage, nextAction: 'Hubungi klien', urgent: false });
    else return;
    setOpen(false);
    setF({ clientId: '', company: '', contact: '', need: '', value: '', stage: 'prospect' });
  };

  return (
    <div className={shell}>
      <PageHeader eyebrow="Modul Bisnis" title="CRM Klien">
        <div className="inline-flex gap-1 rounded-[10px] bg-canvas-seg p-1 text-sm" role="navigation" aria-label="Tampilan CRM">
          {([['pipeline', 'Pipeline'], ['klien', 'Daftar klien'], ['portal', 'Portal klien']] as const).map(([k, l]) => <a key={k} href={href.crm(k)} aria-current={tab === k ? 'page' : undefined} className="flex h-9 items-center rounded-lg px-3.5" style={tab === k ? { background: '#fff', color: '#1F2933', fontWeight: 700 } : { color: '#3D4750' }}>{l}</a>)}
        </div>
        <div className="flex items-center gap-2">
          {tab === 'klien' && (
            <>
              <button
                type="button"
                className="btn btn-outline"
                onClick={async () =>
                  csv('daftar-klien.csv', [
                    ['Perusahaan', 'Kontak', 'Email', 'Telepon', 'Status', 'Total Deal'],
                    ...clients.map((c) => [
                      c.company,
                      c.contact,
                      c.email || '',
                      c.phone || '',
                      c.status,
                      String(sum(deals.filter((d) => d.clientId === c.id && d.stage !== 'lost'))),
                    ]),
                  ])
                }
              >
                <Download size={15} />
                Unduh CSV
              </button>
              {canCrmManage && <button type="button" className="btn btn-outline" onClick={async () => openClient(null)}>
                <Plus size={16} />
                Klien baru
              </button>}
            </>
          )}
          {canCrmManage && <button type="button" className="btn btn-primary" onClick={async () => setOpen(true)}><Plus size={16} />Deal baru</button>}
        </div>
      </PageHeader>

      {tab === 'pipeline' && <>
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
          <Stat label="Nilai pipeline" value={rupiahJt(sum(openDeals))} note={`${openDeals.length} deal terbuka`} />
          <Stat label="Menang 30 hari" value={rupiahJt(sum(won30))} tone="#0B7A6B" note={`${won30.length} deal`} />
          <Stat label="Tingkat menang" value={`${rate}%`} note="90 hari terakhir" />
          <Stat label="Tindak lanjut mendesak" value={openDeals.filter((d) => d.urgent).length} tone="#8A5A00" note="telepon dan email" />
        </div>
        <button type="button" aria-pressed={showLost} className="btn btn-outline btn-sm self-start" onClick={async () => setShowLost(!showLost)}>{showLost ? 'Sembunyikan deal kalah' : `Tampilkan deal kalah (${lostDeals.length})`}</button>
        <div className="flex items-start gap-4 overflow-x-auto pb-2">
          {stages.map((s) => { const ds = stageOf(s.key); return (
            <section key={s.key} aria-label={s.label} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || dragId; if (id) moveDeal(id, s.key); setDragId(null); }} className="flex w-[270px] shrink-0 flex-col gap-2.5 rounded-card bg-line-soft p-3">
              <div className="flex items-baseline justify-between px-1 pt-1"><h2 className="m-0 text-sm font-bold">{s.label} <span className="font-medium text-arang-muted">{ds.length}</span></h2><span className="text-[13px] font-bold text-arang-body">{rupiahJt(sum(ds))}</span></div>
              {ds.map((d) => { const tone = d.stage === 'won' ? TONE.won : d.urgent ? TONE.urgent : TONE.calm; return (
                <div key={d.id} draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', d.id); setDragId(d.id); const ghost = makeDragGhost(e.currentTarget as HTMLElement); e.dataTransfer.setDragImage(ghost, 20, 20); window.setTimeout(() => ghost.remove(), 250); }} onDragEnd={() => setDragId(null)} className="flex cursor-grab flex-col gap-2 rounded-[10px] border border-line bg-white p-3.5">
                  <div className="flex items-center justify-between gap-2"><span className="text-sm font-bold">{cl(d.clientId)?.company}</span><span className="whitespace-nowrap text-[13px] font-extrabold" style={{ color: '#0B5F54' }}>{rupiahJt(d.value)}</span></div>
                  <span className="text-[13px] leading-snug text-arang-body">{d.need}</span>
                  <div className="flex items-center justify-between gap-2 text-xs text-arang-muted"><span>{cl(d.clientId)?.contact}</span><Pill bg={tone[0]} fg={tone[1]} className="font-bold">{d.nextAction}</Pill></div>
                  <div className="flex items-center gap-1.5">
                    <label className="sr-only" htmlFor={`st-${d.id}`}>Pindah tahap</label>
                    <Select id={`st-${d.id}`} className="input input-sm h-8 text-xs flex-1" value={d.stage} onChange={(e) => moveDeal(d.id, e.target.value as DealStage)}>{DEAL_STAGES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}<option value="lost">Kalah</option></Select>
                    {canCrmManage && <button type="button" aria-label={`Ubah deal ${d.need}`} title="Ubah deal" onClick={async () => setEditDeal({ ...d })} className="btn-icon p-1 text-arang-muted"><Pencil size={14} /></button>}
                    {canCrmManage && <button type="button" title="Hapus deal" onClick={async () => await confirmDialog(`Hapus deal "${d.need}"?`) && deleteDeal(d.id)} className="btn-icon p-1 text-arang-muted hover:text-red-600 hover:bg-red-50"><Trash2 size={14} /></button>}
                  </div>
                </div>); })}
              {!ds.length && <span className="py-3 text-center text-[13px] text-arang-muted">Seret deal ke sini</span>}
            </section>); })}
        </div>
      </>}

      {tab === 'klien' && (
        <section className="card overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-sm">
          <thead><tr className="text-left text-xs text-arang-muted">{['Klien', 'Kontak', 'Email', 'Telepon', 'Status', 'Nilai deal', 'Aksi'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold first:pl-5">{h}</th>)}</tr></thead>
          <tbody>{clients.map((c) => <tr key={c.id} className="border-t border-line-soft"><td className="py-3 pl-5 pr-3 font-semibold">{c.company}</td><td className="px-3 py-3">{c.contact}</td><td className="px-3 py-3 text-arang-body">{c.email || '–'}</td><td className="px-3 py-3 text-arang-body">{c.phone || '–'}</td><td className="px-3 py-3"><Pill bg={c.status === 'active' ? '#E3F3F0' : c.status === 'lead' ? '#FDF3DC' : '#ECEEEA'} fg={c.status === 'active' ? '#0B5F54' : c.status === 'lead' ? '#6B4A00' : '#3D4750'} className="font-bold">{c.status === 'active' ? 'Aktif' : c.status === 'lead' ? 'Prospek' : 'Lama'}</Pill></td><td className="px-3 py-3 font-bold">{rupiahJt(sum(deals.filter((d) => d.clientId === c.id && d.stage !== 'lost')))}</td><td className="px-3 py-3"><div className="flex items-center gap-1.5">{c.phone && <a href={`https://wa.me/${c.phone.replace(/[^0-9]/g, '').replace(/^0/, '62')}`} target="_blank" rel="noreferrer" title="Chat WhatsApp" className="btn-icon p-1 text-emerald-600 hover:bg-emerald-50"><MessageCircle size={15} /></a>}{c.email && <a href={`mailto:${c.email}`} title="Kirim Email" className="btn-icon p-1 text-blue-600 hover:bg-blue-50"><Mail size={15} /></a>}{canCrmManage && <button type="button" aria-label={`Ubah klien ${c.company}`} title="Ubah klien" onClick={async () => openClient(c)} className="btn-icon p-1 text-arang-muted"><Pencil size={15} /></button>}{canCrmManage && <button type="button" title="Hapus Klien" onClick={async () => removeClient(c)} className="btn-icon p-1 text-red-500 hover:bg-red-50"><Trash2 size={15} /></button>}</div></td></tr>)}</tbody>
        </table></section>
      )}

      {tab === 'portal' && (
        <div className="flex flex-col gap-4">
          <p className="m-0 max-w-2xl text-sm text-arang-body">Portal klien memberi klien halaman baca-saja untuk memantau progres proyek tanpa perlu akun Rampung. Aktifkan per proyek.</p>
          {projects.filter((p) => p.clientId).map((p) => { const ts = tasks.filter((t) => t.projectId === p.id); const v = pct(ts.filter((t) => t.status === 'done').length, ts.length); return (
            <div key={p.id} className="card flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2"><span className="font-bold">{p.name}</span><span className="text-[13px] text-arang-muted">{cl(p.clientId!)?.company} · {v}% rampung</span><Progress value={v} h={6} /></div>
              <div className="flex items-center gap-2">
                {p.clientPortalEnabled && p.portalToken && <><a className="btn btn-outline btn-sm" href={href.portal(p.portalToken)} target="_blank" rel="noreferrer">Buka portal</a><button type="button" className="btn btn-outline btn-sm" onClick={async () => { navigator.clipboard?.writeText(`${location.origin}/${href.portal(p.portalToken!)}`); notify('Tautan portal disalin', mode === 'server' ? undefined : 'Portal hanya berfungsi setelah masuk dengan akun (bukan mode lokal).', 'success'); }}>Salin tautan</button></>}
                {canPortal ? <PortalToggle id={p.id} on={p.clientPortalEnabled} tokenOf={p.portalToken} /> : <span className="text-[13px] text-arang-muted">{p.clientPortalEnabled ? 'Portal aktif' : 'Portal nonaktif'} · diatur peran dengan izin portal</span>}
              </div>
            </div>); })}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Deal baru" footer={<><button type="button" className="btn btn-outline" onClick={async () => setOpen(false)}>Batal</button><button type="button" className="btn btn-primary" onClick={submit}>Simpan deal</button></>}>
        <div className="flex flex-col gap-4">
          <Field label="Klien" htmlFor="dc"><Select id="dc" className="input" value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}><option value="">Pilih klien...</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.company}</option>)}<option value="new">+ Klien baru</option></Select></Field>
          {f.clientId === 'new' && <div className="grid grid-cols-2 gap-3"><Field label="Nama perusahaan" htmlFor="dn"><input id="dn" className="input" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field><Field label="Nama kontak" htmlFor="dk"><input id="dk" className="input" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field></div>}
          <Field label="Kebutuhan klien" htmlFor="dnd"><input id="dnd" className="input" placeholder="Contoh: Website profil perusahaan" value={f.need} onChange={(e) => setF({ ...f, need: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Nilai (juta rupiah)" htmlFor="dv"><input id="dv" type="number" min={0} className="input" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field><Field label="Tahap" htmlFor="ds"><Select id="ds" className="input" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value as DealStage })}>{DEAL_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></Field></div>
        </div>
      </Modal>

      {editDeal && <DealDialog deal={editDeal} clients={clients} onClose={() => setEditDeal(null)} onSave={(p) => { updateDeal(editDeal.id, p); setEditDeal(null); }} />}

      <Modal open={clientModal} onClose={() => setClientModal(false)} title={editClient ? 'Ubah klien' : 'Klien baru'} footer={<><button type="button" className="btn btn-outline" onClick={async () => setClientModal(false)}>Batal</button><button type="button" className="btn btn-primary" disabled={!cf.company.trim()} onClick={saveClient}>Simpan klien</button></>}>
        <div className="flex flex-col gap-4">
          <Field label="Nama perusahaan / klien" htmlFor="cl-co"><input id="cl-co" required className="input" placeholder="PT Maju Bersama" value={cf.company} onChange={(e) => setCf({ ...cf, company: e.target.value })} /></Field>
          <Field label="Nama kontak (PIC)" htmlFor="cl-ct"><input id="cl-ct" className="input" placeholder="Budi Santoso" value={cf.contact} onChange={(e) => setCf({ ...cf, contact: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email" htmlFor="cl-em"><input id="cl-em" type="email" className="input" placeholder="budi@majubersama.com" value={cf.email} onChange={(e) => setCf({ ...cf, email: e.target.value })} /></Field>
            <Field label="Nomor WhatsApp" htmlFor="cl-ph"><input id="cl-ph" className="input" placeholder="08123456789" value={cf.phone} onChange={(e) => setCf({ ...cf, phone: e.target.value })} /></Field>
          </div>
          <Field label="Status" htmlFor="cl-st">
            <Select id="cl-st" className="input" value={cf.status} onChange={(e) => setCf({ ...cf, status: e.target.value as 'lead' | 'active' | 'past' })}>
              <option value="lead">Prospek (Lead)</option>
              <option value="active">Aktif</option>
              <option value="past">Klien lama</option>
            </Select>
          </Field>
        </div>
      </Modal>
    </div>
  );
};

const DealDialog: React.FC<{ deal: Deal; clients: Client[]; onClose: () => void; onSave: (p: Partial<Deal>) => void }> = ({ deal, clients, onClose, onSave }) => {
  const [f, setF] = useState({ clientId: deal.clientId, need: deal.need, value: String(deal.value / 1_000_000), nextAction: deal.nextAction, urgent: deal.urgent });
  const value = Math.round(Number(f.value) * 1_000_000);
  const ready = !!f.clientId && !!f.need.trim() && value > 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ready) onSave({ clientId: f.clientId, need: f.need.trim(), value, nextAction: f.nextAction.trim() || '-', urgent: f.urgent });
  };
  return (
    <Modal open onClose={onClose} title="Ubah deal" footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Batal</button><button type="submit" form="form-deal" className="btn btn-primary" disabled={!ready}>Simpan</button></>}>
      <form id="form-deal" onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Klien" htmlFor="ud-c"><Select id="ud-c" className="input" value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}>{!clients.some((c) => c.id === f.clientId) && <option value={f.clientId}>Klien dihapus</option>}{clients.map((c) => <option key={c.id} value={c.id}>{c.company}</option>)}</Select></Field>
        <Field label="Kebutuhan klien" htmlFor="ud-n"><input id="ud-n" className="input" value={f.need} onChange={(e) => setF({ ...f, need: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Nilai (juta rupiah)" htmlFor="ud-v"><input id="ud-v" type="number" min={0} step="any" className="input" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field><Field label="Tindak lanjut" htmlFor="ud-a"><input id="ud-a" className="input" placeholder="Contoh: Kirim proposal" value={f.nextAction} onChange={(e) => setF({ ...f, nextAction: e.target.value })} /></Field></div>
        <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} style={{ accentColor: '#0B7A6B' }} className="h-[18px] w-[18px]" />Tindak lanjut mendesak</label>
      </form>
    </Modal>
  );
};

const PortalToggle: React.FC<{ id: string; on: boolean; tokenOf?: string }> = ({ id, on, tokenOf }) => {
  const { updateProject, canUseModule, setModal, notify } = useApp();
  return <button type="button" role="switch" aria-checked={on} aria-label="Portal klien" onClick={async () => { if (!canUseModule('integrations')) { notify('Portal klien ada di paket Bisnis'); setModal('pricing'); return; } updateProject(id, { clientPortalEnabled: !on, ...(!on && !tokenOf ? { portalToken: randomToken() } : {}) }); }} className="relative h-7 w-12 cursor-pointer rounded-full border-0 transition-colors" style={{ background: on ? '#0B7A6B' : '#C9CEC8' }}><span className="absolute top-1 h-5 w-5 rounded-full bg-white transition-all" style={{ left: on ? 24 : 4 }} /></button>;
};

/* ---------------- SDM ---------------- */
export const SdmPage: React.FC = () => {
  const { workspace, attendances, leaves, users, user, me, tasks, checkIn, checkOut, addLeave, decideLeave, canCancelLeave, cancelLeave, mode, notify, can } = useApp();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ type: 'tahunan', startDate: relDay(7), endDate: relDay(7), reason: '' });
  const [emps, setEmps] = useState<ApiEmployee[]>([]);
  const [empOpen, setEmpOpen] = useState(false);
  const [editEmp, setEditEmp] = useState<ApiEmployee | null>(null);
  const [ef, setEf] = useState({ name: '', userId: '', position: '', department: '', joinDate: '', status: 'active' as 'active' | 'inactive' });
  const [empBusy, setEmpBusy] = useState(false);
  const server = mode === 'server';
  const empFail = (e: unknown) => notify('Gagal', e instanceof ApiError ? e.message : 'Terjadi kesalahan.');
  const loadEmployees = useCallback(() => {
    if (!server) return;
    api.employees().then((r) => setEmps(r.employees)).catch(() => undefined);
  }, [server]);
  useEffect(() => { loadEmployees(); }, [loadEmployees]);
  const emptyEmp = () => ({ name: '', userId: '', position: '', department: '', joinDate: '', status: 'active' as 'active' | 'inactive' });
  const openEmp = (e: ApiEmployee | null) => {
    setEditEmp(e);
    setEf(e ? { name: e.name, userId: e.userId ?? '', position: e.position, department: e.department, joinDate: e.joinDate, status: e.status } : emptyEmp());
    setEmpOpen(true);
  };
  const saveEmp = async () => {
    if (!ef.name.trim()) return;
    setEmpBusy(true);
    const body = { name: ef.name.trim(), userId: ef.userId || null, position: ef.position.trim(), department: ef.department.trim(), joinDate: ef.joinDate, status: ef.status };
    try {
      if (editEmp) await api.updateEmployee(editEmp.id, body);
      else await api.createEmployee(body);
      notify(editEmp ? 'Karyawan diperbarui' : 'Karyawan ditambahkan', ef.name.trim(), 'success');
      setEmpOpen(false);
      loadEmployees();
    } catch (e) { empFail(e); } finally { setEmpBusy(false); }
  };
  if (!workspace.enabledModules.sdm) return <Locked name="SDM" />;
  if (!can('sdm.view')) return <div className={shell}><Empty title="Akses terbatas" text="Peran Anda tidak memiliki izin melihat data SDM." /></div>;
  const today = todayISO();
  const mine = attendances.find((a) => a.userId === me.id && a.date === today);
  const isAdmin = can('sdm.manage');
  const canApprove = can('cuti.approve');
  const tone = { hadir: ['#E3F3F0', '#0B5F54'], terlambat: ['#FDF3DC', '#6B4A00'], izin: ['#E6EFFA', '#1D5FA8'], cuti: ['#F0EBFB', '#5B3AA8'] } as const;
  const lt = { pending: ['Menunggu', '#FDF3DC', '#6B4A00'], approved: ['Disetujui', '#E3F3F0', '#0B5F54'], rejected: ['Ditolak', '#FDECEA', '#B42318'] } as const;
  return (
    <div className={shell}>
      <PageHeader eyebrow="Modul Bisnis" title="SDM">
        <button
          type="button"
          className="btn btn-outline"
          onClick={async () =>
            csv('daftar-presensi.csv', [
              ['Tanggal', 'Nama Anggota', 'Jam Masuk', 'Jam Pulang', 'Status'],
              ...attendances.map((a) => [
                a.date,
                user(a.userId)?.name || '',
                a.checkIn || '',
                a.checkOut || '',
                a.status,
              ]),
            ])
          }
        >
          <Download size={15} />
          Unduh CSV
        </button>
        <button type="button" className="btn btn-primary" onClick={async () => setOpen(true)}>
          <Plus size={15} />
          Ajukan cuti
        </button>
      </PageHeader>
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-arang p-5 text-white" style={{ color: '#fff' }}>
        <div className="flex flex-col gap-1"><span className="text-[13px]" style={{ color: '#C9D1D6' }}>Absensi hari ini · {fmtDayDate(today)}</span><span className="text-lg font-bold">{!mine ? 'Belum check-in' : mine.checkOut ? `Selesai · ${mine.checkIn} – ${mine.checkOut}` : `Masuk pukul ${mine.checkIn}`}</span></div>
        {!mine ? <button type="button" className="btn btn-kunyit" onClick={checkIn}>Check-in</button> : !mine.checkOut ? <button type="button" className="btn btn-kunyit" onClick={checkOut}>Check-out</button> : null}
      </section>
      <div className="flex flex-wrap items-start gap-4">
        <section className="card min-w-0 flex-[3_1_480px] overflow-x-auto"><div className="border-b border-line-soft px-5 py-4"><h2 className="card-title">Kehadiran terbaru</h2></div>
          <table className="w-full min-w-[560px] border-collapse text-sm"><thead><tr className="text-left text-xs text-arang-muted">{['Tanggal', 'Anggota', 'Masuk', 'Pulang', 'Status'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold first:pl-5">{h}</th>)}</tr></thead>
            <tbody>{!attendances.length && <tr className="border-t border-line-soft"><td colSpan={5} className="px-5 py-6 text-center text-sm text-arang-muted">Belum ada absensi. Tekan Check-in untuk mencatat kehadiran hari ini.</td></tr>}{[...attendances].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map((a) => <tr key={a.id} className="border-t border-line-soft"><td className="py-3 pl-5 pr-3 text-arang-muted">{fmtDayDate(a.date)}</td><td className="px-3 py-3 font-semibold">{user(a.userId).shortName}</td><td className="px-3 py-3">{a.checkIn}</td><td className="px-3 py-3">{a.checkOut ?? '–'}</td><td className="px-3 py-3"><Pill bg={tone[a.status][0]} fg={tone[a.status][1]} className="font-bold">{a.status.charAt(0).toUpperCase() + a.status.slice(1)}</Pill></td></tr>)}</tbody></table></section>
        <section className="card flex min-w-0 flex-[2_1_300px] flex-col gap-3.5 p-5"><h2 className="card-title">Kapasitas tim</h2>
          {users.map((u) => { const n = tasks.filter((t) => t.assigneeId === u.id && t.status !== 'done').length; const onLeave = leaves.some((l) => l.userId === u.id && l.status === 'approved' && l.startDate <= today && l.endDate >= today); return <div key={u.id} className="flex items-center gap-3"><Avatar userId={u.id} size={32} /><div className="flex flex-1 flex-col gap-1.5"><div className="flex justify-between text-[13px]"><span className="font-semibold">{u.name}</span><span className="text-arang-muted">{onLeave ? 'Cuti' : `${n} tugas`}</span></div><Progress value={n * 10} color={n > 10 ? '#B42318' : '#0F9D8A'} /></div></div>; })}</section>
      </div>
      <section className="card flex flex-col p-5"><h2 className="card-title mb-2">Pengajuan cuti</h2>
        {!leaves.length && <span className="py-3 text-sm text-arang-muted">Belum ada pengajuan.</span>}
        {leaves.map((l) => <div key={l.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft py-3 text-sm"><div className="flex flex-col gap-0.5"><span className="font-semibold">{user(l.userId).name} · Cuti {l.type ?? ''}</span><span className="text-xs text-arang-muted">{fmtDate(l.startDate)} – {fmtDate(l.endDate)}{l.reason ? ` · ${l.reason}` : ''}</span></div><div className="flex items-center gap-2"><Pill bg={lt[l.status][1]} fg={lt[l.status][2]} className="font-bold">{lt[l.status][0]}</Pill>{l.status === 'pending' && canApprove && <><button type="button" className="btn btn-outline btn-sm" onClick={async () => decideLeave(l.id, false)}>Tolak</button><button type="button" className="btn btn-primary btn-sm" onClick={async () => decideLeave(l.id, true)}>Setujui</button></>}{canCancelLeave(l) && <button type="button" className="btn btn-ghost btn-sm" onClick={async () => await confirmDialog(`Batalkan cuti ${user(l.userId).name} (${fmtDate(l.startDate)} – ${fmtDate(l.endDate)})?`) && cancelLeave(l.id)}>Batalkan</button>}</div></div>)}
      </section>

      <section className="card flex flex-col p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="card-title">Data karyawan</h2>
          {isAdmin && <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline btn-sm" onClick={async () => api.importEmployees().then((r) => { setEmps(r.employees); notify('Anggota diimpor', `${r.imported} karyawan baru dibuat.`, 'success'); }).catch(empFail)}>Impor anggota</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={async () => openEmp(null)}><Plus size={14} />Tambah karyawan</button>
          </div>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead><tr className="text-left text-xs text-arang-muted">{['Nama', 'Posisi', 'Departemen', 'Bergabung', 'Status', ''].map((h) => <th key={h} className="px-3 py-2.5 font-semibold first:pl-0">{h || <span className="sr-only">Aksi</span>}</th>)}</tr></thead>
            <tbody>
              {!emps.length && <tr className="border-t border-line-soft"><td colSpan={6} className="px-3 py-6 text-center text-arang-muted">Belum ada data karyawan. Tambahkan manual atau impor dari anggota workspace.</td></tr>}
              {emps.map((e) => (
                <tr key={e.id} className="border-t border-line-soft">
                  <td className="py-3 pl-0 pr-3 font-semibold">{e.name}{e.userId && <span className="ml-1.5 text-xs font-normal text-arang-muted">terhubung akun</span>}</td>
                  <td className="px-3 py-3 text-arang-body">{e.position || '–'}</td>
                  <td className="px-3 py-3 text-arang-body">{e.department || '–'}</td>
                  <td className="px-3 py-3 text-arang-muted">{e.joinDate ? fmtDate(e.joinDate) : '–'}</td>
                  <td className="px-3 py-3"><Pill bg={e.status === 'active' ? '#E3F3F0' : '#ECEEEA'} fg={e.status === 'active' ? '#0B5F54' : '#3D4750'} className="font-bold">{e.status === 'active' ? 'Aktif' : 'Nonaktif'}</Pill></td>
                  <td className="px-3 py-2">
                    {isAdmin && <span className="flex justify-end gap-0.5">
                      <button type="button" aria-label={`Ubah ${e.name}`} title="Ubah" className="btn-icon border-0" onClick={async () => openEmp(e)}><Pencil size={14} /></button>
                      <button type="button" aria-label={`Hapus ${e.name}`} title="Hapus" className="btn-icon border-0 hover:text-danger" onClick={async () => await confirmDialog(`Hapus karyawan "${e.name}"?`) && api.deleteEmployee(e.id).then(() => { notify('Karyawan dihapus'); loadEmployees(); }).catch(empFail)}><Trash2 size={14} /></button>
                    </span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!isAdmin && <span className="mt-2 text-[13px] text-arang-muted">Peran Anda tidak memiliki izin mengubah data karyawan.</span>}
      </section>

      <Modal open={empOpen} onClose={() => setEmpOpen(false)} title={editEmp ? 'Ubah karyawan' : 'Tambah karyawan'} footer={<><button type="button" className="btn btn-outline" onClick={async () => setEmpOpen(false)}>Batal</button><button type="button" className="btn btn-primary" disabled={empBusy || !ef.name.trim()} onClick={saveEmp}>Simpan</button></>}>
        <div className="flex flex-col gap-4">
          <Field label="Nama" htmlFor="emp-name"><input id="emp-name" className="input" required value={ef.name} onChange={(e) => setEf({ ...ef, name: e.target.value })} /></Field>
          <Field label="Akun anggota" htmlFor="emp-user" hint="Opsional. Hubungkan karyawan dengan anggota workspace agar cuti/absensi tercatat atas namanya.">
            <Select id="emp-user" className="input" value={ef.userId} onChange={(e) => setEf({ ...ef, userId: e.target.value })}>
              <option value="">Tanpa akun</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Posisi" htmlFor="emp-pos"><input id="emp-pos" className="input" value={ef.position} onChange={(e) => setEf({ ...ef, position: e.target.value })} /></Field>
            <Field label="Departemen" htmlFor="emp-dept"><input id="emp-dept" className="input" value={ef.department} onChange={(e) => setEf({ ...ef, department: e.target.value })} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tanggal bergabung" htmlFor="emp-join"><input id="emp-join" type="date" className="input" value={ef.joinDate} onChange={(e) => setEf({ ...ef, joinDate: e.target.value })} /></Field>
            <Field label="Status" htmlFor="emp-status"><Select id="emp-status" className="input" value={ef.status} onChange={(e) => setEf({ ...ef, status: e.target.value as 'active' | 'inactive' })}><option value="active">Aktif</option><option value="inactive">Nonaktif</option></Select></Field>
          </div>
        </div>
      </Modal>

      <Modal open={open} onClose={() => setOpen(false)} title="Ajukan cuti" footer={<><button type="button" className="btn btn-outline" onClick={async () => setOpen(false)}>Batal</button><button type="button" className="btn btn-primary" disabled={!f.reason.trim() || f.endDate < f.startDate} onClick={async () => { addLeave({ ...f, type: f.type as never }); setOpen(false); setF({ ...f, reason: '' }); }}>Kirim</button></>}>
        <div className="flex flex-col gap-4">
          <Field label="Jenis cuti" htmlFor="lt"><Select id="lt" className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="tahunan">Tahunan</option><option value="sakit">Sakit</option><option value="khusus">Khusus</option></Select></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Mulai" htmlFor="ls"><input id="ls" type="date" className="input" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field><Field label="Selesai" htmlFor="le"><input id="le" type="date" className="input" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field></div>
          <Field label="Alasan" htmlFor="lr"><textarea id="lr" className="input min-h-[90px]" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
};

export { go, Segmented };
