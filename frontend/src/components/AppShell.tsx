import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell, CalendarDays, Check, CheckSquare, ChevronDown, Clock, Columns3, FileText, Home, Inbox, LayoutTemplate, List, Lock, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search,
  Settings, Shield, Sparkles, Store, Table2, Tag, UserCheck, Users, Wallet, X, Zap, ChartNoAxesGantt, Layers,
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import { go, href } from '../store/router';
import type { ProjectView, Route } from '../types';
import { Avatar, Logo } from './ui';
import { NotificationPanel } from './NotificationPanel';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { fmtClock, fmtDate, projectKey } from '../lib/format';

/** Tampilan proyek di sidebar (ditampilkan di dalam dashboard saat proyek dipilih). */
export const PROJECT_VIEWS: { key: ProjectView; label: string; icon: React.ReactNode }[] = [
  { key: 'kanban', label: 'Papan', icon: <Columns3 size={16} /> },
  { key: 'list', label: 'Daftar', icon: <List size={16} /> },
  { key: 'backlog', label: 'Backlog', icon: <Layers size={16} /> },
  { key: 'kalender', label: 'Kalender', icon: <CalendarDays size={16} /> },
  { key: 'timeline', label: 'Linimasa', icon: <ChartNoAxesGantt size={16} /> },
  { key: 'tabel', label: 'Tabel', icon: <Table2 size={16} /> },
  { key: 'docs', label: 'Dokumen', icon: <FileText size={16} /> },
];

/* ───────────────────────── Sidebar ───────────────────────── */

const SideLink: React.FC<{ to: string; active?: boolean; icon?: React.ReactNode; children: React.ReactNode; badge?: React.ReactNode; onNavigate?: () => void }> = ({ to, active, icon, children, badge, onNavigate }) => (
  <a
    href={to}
    onClick={onNavigate}
    aria-current={active ? 'page' : undefined}
    className={`relative flex min-h-[36px] items-center justify-between gap-2 rounded-lg px-3 text-[13.5px] transition-colors ${active ? 'bg-brand-soft font-semibold' : 'hover:bg-line-soft'}`}
    style={{ color: active ? '#0B5F54' : '#3D4750' }}
  >
    {active && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-brand-bright" />}
    <span className="flex min-w-0 items-center gap-2.5"><span className={active ? 'text-brand' : 'text-arang-muted'}>{icon}</span><span className="truncate">{children}</span></span>
    {badge}
  </a>
);

const SyncBadge: React.FC = () => {
  const { mode, syncStatus } = useApp();
  const [text, color] = mode === 'local' ? ['Belum masuk', '#8A5A00']
    : syncStatus === 'saving' ? ['Menyimpan ke server...', '#5B6670']
    : syncStatus === 'error' ? ['Gagal menyimpan, mencoba lagi...', '#B42318']
    : ['Tersimpan di server', '#0B5F54'];
  return <span className="px-3 pt-1 text-xs font-medium" style={{ color }} role="status">● {text}</span>;
};

/** Baca/tulis preferensi tampilan sidebar di localStorage (aman bila penyimpanan diblokir). */
const readStoredFlag = (key: string, fallback: boolean) => {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v === '1'; } catch { return fallback; }
};
const storeFlag = (key: string, value: boolean) => {
  try { localStorage.setItem(key, value ? '1' : '0'); } catch { /* penyimpanan dinonaktifkan */ }
};

/** Proyek aktif saat ini (persisten di localStorage supaya tetap ada di halaman tanpa proyek). */
const readStoredProject = () => {
  try { return localStorage.getItem('rampung_active_project') || ''; } catch { return ''; }
};
const storeProjectFlag = (id: string) => {
  try {
    if (id) localStorage.setItem('rampung_active_project', id);
    else localStorage.removeItem('rampung_active_project');
  } catch { /* penyimpanan dinonaktifkan */ }
};

/** Grup menu sidebar yang bisa dibuka/tutup. */
const SideGroup: React.FC<{ label: string; open: boolean; onToggle: () => void; children: React.ReactNode }> = ({ label, open, onToggle, children }) => (
  <div className="flex flex-col gap-0.5">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="section-label flex w-full cursor-pointer items-center justify-between border-0 bg-transparent text-left hover:text-arang"
    >
      <span>{label}</span>
      <ChevronDown size={13} className={`shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
    </button>
    {open && children}
  </div>
);

const Sidebar: React.FC<{ route: Route; close: () => void; projectId?: string }> = ({ route, close, projectId }) => {
  const { workspace, spaces, projects, clients, notifications, me, canUseModule, setModal, can } = useApp();
  const unread = notifications.filter((n) => n.userId === me.id && !n.read).length;
  const m = workspace.enabledModules;
  const project = projectId ? projects.find((p) => p.id === projectId) : undefined;
  const view: ProjectView | undefined = route.page === 'dashboard' ? route.view : undefined;
  const planLabel = workspace.plan.charAt(0).toUpperCase() + workspace.plan.slice(1);

  // Status buka/tutup tiap grup menu (disimpan agar tetap sama saat halaman dimuat ulang).
  const [groups, setGroups] = useState<Record<string, boolean>>(() => ({
    kerja: readStoredFlag('rampung_sidebar_group_kerja', true),
    modul: readStoredFlag('rampung_sidebar_group_modul', true),
    proyek: readStoredFlag('rampung_sidebar_group_proyek', true),
  }));
  const toggleGroup = (key: string) => setGroups((prev) => {
    const next = { ...prev, [key]: !prev[key] };
    storeFlag(`rampung_sidebar_group_${key}`, next[key]);
    return next;
  });

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      <div className="flex items-center justify-between">
        <a href={href.beranda} onClick={close}><Logo /></a>
        <button type="button" aria-label="Tutup menu" onClick={close} className="btn-icon border-0 lg:hidden"><X size={18} /></button>
      </div>

      <SideGroup label="RUANG KERJA" open={groups.kerja} onToggle={() => toggleGroup('kerja')}>
        <nav aria-label="Menu utama" className="flex flex-col gap-0.5">
          <SideLink to={href.beranda} active={route.page === 'beranda'} icon={<Home size={16} />} onNavigate={close}>Beranda</SideLink>
          <SideLink to={href.tugasSaya} active={route.page === 'tugas-saya'} icon={<CheckSquare size={16} />} onNavigate={close}>Tugas Saya</SideLink>
          <SideLink to={href.inbox} active={route.page === 'inbox'} icon={<Inbox size={16} />} onNavigate={close}
            badge={unread > 0 ? <span className="rounded-full bg-kunyit px-1.5 text-[11px] font-bold text-kunyit-ink">{unread}</span> : null}>Inbox</SideLink>
          {can('anggota.view') && <SideLink to={href.anggota} active={route.page === 'anggota'} icon={<Users size={16} />} onNavigate={close}>Anggota</SideLink>}
          {can('otomasi.view') && <SideLink to={href.otomasi} active={route.page === 'otomasi'} icon={<Zap size={16} />} onNavigate={close}>Otomasi</SideLink>}
          {can('template.view') && <SideLink to={href.template} active={route.page === 'template'} icon={<LayoutTemplate size={16} />} onNavigate={close}>Template</SideLink>}
        </nav>
      </SideGroup>

      <SideGroup label="MODUL BISNIS" open={groups.modul} onToggle={() => toggleGroup('modul')}>
        {[
          { key: 'crm' as const, show: can('crm.view'), to: href.crm(), label: 'CRM Klien', icon: <Users size={16} />, active: route.page === 'crm' },
          { key: 'finance' as const, show: can('keuangan.view'), to: href.keuangan, label: 'Keuangan', icon: <Wallet size={16} />, active: route.page === 'keuangan' },
          { key: 'timeTracking' as const, show: can('waktu.view'), to: href.time, label: 'Time Tracking', icon: <Clock size={16} />, active: route.page === 'time' },
          { key: 'sdm' as const, show: can('sdm.view'), to: href.sdm, label: 'SDM', icon: <UserCheck size={16} />, active: route.page === 'sdm' },
          { key: 'integrations' as const, show: can('integrasi.view'), to: href.integrasi, label: 'Integrasi', icon: <Zap size={16} />, active: route.page === 'integrasi' },
        ].filter((x) => x.show).map((x) => {
          const locked = !m[x.key];
          return locked ? (
            <button key={x.key} type="button" onClick={() => { setModal(canUseModule(x.key) ? 'modules' : 'pricing'); close(); }} className="flex min-h-[38px] w-full cursor-pointer items-center justify-between rounded-lg border-0 bg-transparent px-3 text-left text-[13.5px] font-medium text-arang-muted hover:bg-line-soft">
              <span className="flex min-w-0 items-center gap-2.5"><span className="text-arang-muted/70">{x.icon}</span><span className="truncate">{x.label}</span></span>
              <Lock size={14} className="shrink-0 text-arang-muted/70" />
            </button>
          ) : (
            <SideLink key={x.key} to={x.to} active={x.active} icon={x.icon} onNavigate={close}>{x.label}</SideLink>
          );
        })}
      </SideGroup>

      <SideGroup label="PROYEK" open={groups.proyek} onToggle={() => toggleGroup('proyek')}>
        {projects.filter((p) => p.id === projectId).map((p) => {
          const activeProject = projectId === p.id;
          return (
            <div key={p.id} className="flex flex-col gap-0.5">
              <span className="px-3 pt-1 text-[11px] font-semibold uppercase tracking-wide text-arang-muted" title={p.name}>{p.shortName}</span>
              <SideLink to={href.dashboard(p.id, 'list')} active={activeProject && view === 'list'} icon={<List size={16} />} onNavigate={close}>Daftar Pekerjaan</SideLink>
              {p.enableSprints && <SideLink to={href.dashboard(p.id, 'backlog')} active={activeProject && view === 'backlog'} icon={<Layers size={16} />} onNavigate={close}>Backlog</SideLink>}
              {PROJECT_VIEWS.filter((v) => !['kanban', 'list', 'backlog'].includes(v.key)).map((v) => (
                <SideLink key={v.key} to={href.dashboard(p.id, v.key)} active={activeProject && view === v.key} icon={v.icon} onNavigate={close}>{v.label}</SideLink>
              ))}
            </div>
          );
        })}
      </SideGroup>

      <div className="mt-auto flex flex-col gap-2 border-t border-line-soft pt-3">
        <WorkspaceSwitcher onDone={close} />
        <button type="button" onClick={() => { setModal('pricing'); close(); }} className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-line bg-white px-3 py-2 text-left shadow-[0_1px_2px_rgba(16,24,40,.04)] hover:border-line-strong">
          <span className="min-w-0 text-[13px] font-semibold text-arang-muted">Paket {planLabel}{workspace.planUntil ? ` · s.d. ${fmtDate(workspace.planUntil.slice(0, 10))}` : ''}</span>
          <ChevronDown size={15} className="text-arang-muted" />
        </button>
        <SyncBadge />
      </div>
    </div>
  );
};

/* ───────────────────────── Bar atas ───────────────────────── */

/** Menu tarik-turun sederhana: tutup saat klik di luar atau Escape. */
const Dropdown: React.FC<{ label: React.ReactNode; ariaLabel: string; active?: boolean; align?: 'left' | 'right'; button?: 'text' | 'icon'; children: (close: () => void) => React.ReactNode }> = ({ label, ariaLabel, active, align = 'left', button = 'text', children }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        className={button === 'icon'
          ? 'flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent hover:bg-line-soft'
          : `flex h-9 cursor-pointer items-center gap-1 rounded-lg border-0 px-3 text-[13.5px] font-semibold hover:bg-line-soft ${active ? 'bg-brand-soft' : 'bg-transparent'}`}
        style={button === 'text' ? { color: active ? '#0B5F54' : '#3D4750' } : undefined}
      >
        {label}{button === 'text' && <ChevronDown size={14} className="text-arang-muted" />}
      </button>
      {open && (
        <div role="menu" className={`absolute top-[calc(100%+6px)] z-50 min-w-[240px] max-w-[320px] rounded-xl border border-line bg-white p-1.5 shadow-pop ${align === 'right' ? 'right-0' : 'left-0'}`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
};

const MenuItem: React.FC<{ to?: string; onClick?: () => void; icon?: React.ReactNode; children: React.ReactNode; hint?: React.ReactNode; danger?: boolean }> = ({ to, onClick, icon, children, hint, danger }) => {
  const cls = 'flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-[13.5px] hover:bg-canvas';
  const color = danger ? '#B42318' : '#1F2933';
  const inner = (<><span className="text-arang-muted">{icon}</span><span className="min-w-0 flex-1 truncate">{children}</span>{hint && <span className="text-xs text-arang-muted">{hint}</span>}</>);
  return to
    ? <a role="menuitem" href={to} onClick={onClick} className={cls} style={{ color }}>{inner}</a>
    : <button type="button" role="menuitem" onClick={onClick} className={cls} style={{ color }}>{inner}</button>;
};

const TopLink: React.FC<{ to: string; active: boolean; children: React.ReactNode }> = ({ to, active, children }) => (
  <a href={to} aria-current={active ? 'page' : undefined} className={`flex h-9 items-center rounded-lg px-3 text-[13.5px] font-semibold hover:bg-line-soft ${active ? 'bg-brand-soft' : ''}`} style={{ color: active ? '#0B5F54' : '#3D4750' }}>{children}</a>
);

const TopBar: React.FC<{ route: Route; openMenu: () => void; sidebarOpen: boolean; toggleSidebar: () => void; projectId?: string; onSelectProject: (id: string) => void }> = ({ route, openMenu, sidebarOpen, toggleSidebar, projectId, onSelectProject }) => {
  const { workspace, projects, notifications, me, account, setModal, logout, can, deleteProject, notify } = useApp();
  const unread = notifications.filter((n) => n.userId === me.id && !n.read).length;
  const activeProjectId = projectId;
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects.find((p) => p.status === 'active') ?? projects[0];
  const m = workspace.enabledModules;
  const isSuperAdmin = account?.is_superadmin === true; // ditentukan server, bukan daftar email di klien
  const planLabel = workspace.plan.charAt(0).toUpperCase() + workspace.plan.slice(1);
  const [notifOpen, setNotifOpen] = useState(false);
  const closeNotif = useCallback(() => setNotifOpen(false), []);
  const moduleItems = [
    m.crm && can('crm.view') && { to: href.crm(), label: 'CRM Klien', icon: <Users size={15} /> },
    m.finance && can('keuangan.view') && { to: href.keuangan, label: 'Keuangan', icon: <Wallet size={15} /> },
    m.timeTracking && can('waktu.view') && { to: href.time, label: 'Time Tracking', icon: <Clock size={15} /> },
    m.sdm && can('sdm.view') && { to: href.sdm, label: 'SDM', icon: <UserCheck size={15} /> },
    m.integrations && can('integrasi.view') && { to: href.integrasi, label: 'Integrasi', icon: <Zap size={15} /> },
  ].filter(Boolean) as { to: string; label: string; icon: React.ReactNode }[];

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-1.5 border-b border-line bg-white/95 px-3 backdrop-blur sm:px-4">
      <button type="button" aria-label="Buka menu" onClick={openMenu} className="btn-icon border-0 lg:hidden"><Menu size={18} /></button>
      <button
        type="button"
        id="btn-sidebar-toggle"
        aria-label={sidebarOpen ? 'Tutup sidebar' : 'Buka sidebar'}
        aria-expanded={sidebarOpen}
        aria-controls="sidebar-desktop"
        title={sidebarOpen ? 'Tutup sidebar' : 'Buka sidebar'}
        onClick={toggleSidebar}
        className="btn-icon hidden border-0 bg-transparent lg:inline-flex"
      >
        {sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
      </button>

      <nav aria-label="Navigasi utama" className="hidden items-center gap-0.5 lg:flex">
        <Dropdown label="Proyek" ariaLabel="Menu proyek" active={route.page === 'dashboard' && !!route.projectId}>
          {(close) => (
            <>
              {activeProject && (
                <>
                  <div className="px-2.5 py-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-arang-muted">Proyek sekarang</div>
                    <div className="mt-1 truncate text-[13.5px] font-semibold text-arang">{activeProject.name}</div>
                  </div>
                  <div className="my-1 border-t border-line-soft" />
                </>
              )}
              {projects.filter((p) => p.status !== 'completed').map((p) => {
                const isActive = p.id === activeProject?.id;
                return (
                  <MenuItem key={p.id} onClick={() => { close(); onSelectProject(p.id); }} icon={isActive ? <Check size={15} /> : undefined} hint={isActive ? 'aktif' : p.shortName}>
                    {p.name}
                  </MenuItem>
                );
              })}
              {can('proyek.manage') && <MenuItem onClick={() => { close(); setModal('project'); }} icon={<Plus size={15} />}>Tambah proyek baru</MenuItem>}
            </>
          )}
        </Dropdown>
      </nav>


      <div className="flex-1" />

      <button
        type="button"
        id="btn-sidebar-search"
        onClick={() => setModal('command')}
        className="hidden h-9 w-[260px] cursor-pointer items-center justify-between rounded-lg border border-line bg-canvas px-3 text-[13px] text-arang-muted transition hover:border-line-strong hover:bg-white md:flex"
      >
        <span className="flex items-center gap-2"><Search size={14} />Cari apa saja…</span>
        <kbd className="rounded border border-line bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold">Ctrl K</kbd>
      </button>
      <button type="button" aria-label="Pencarian cepat" onClick={() => setModal('command')} className="btn-icon border-0 md:hidden"><Search size={18} /></button>

      {m.aiAssistant && can('proyek.manage') && <button type="button" aria-label="Asisten AI" title="Asisten AI" onClick={() => setModal('ai')} className="btn-icon hidden border-0 bg-transparent sm:inline-flex"><Sparkles size={17} /></button>}
      <button type="button" onClick={() => setNotifOpen(true)} aria-label={`Notifikasi${unread ? `, ${unread} belum dibaca` : ''}`} title="Notifikasi" className="btn-icon relative border-0 bg-transparent"><Bell size={17} />{unread > 0 && <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-kunyit px-1 text-[10px] font-bold text-kunyit-ink">{unread}</span>}</button>
      <NotificationPanel open={notifOpen} onClose={closeNotif} />
      <a href={href.pengaturan} aria-label="Pengaturan" title="Pengaturan" className="btn-icon hidden border-0 bg-transparent sm:inline-flex" style={route.page === 'pengaturan' ? { background: '#E3F3F0' } : undefined}><Settings size={17} /></a>

      <Dropdown button="icon" align="right" ariaLabel="Menu akun" label={<Avatar userId={me.id} size={30} />}>
        {(close) => (
          <>
            <div className="flex items-center gap-3 px-2.5 pb-2 pt-1.5">
              <Avatar userId={me.id} size={38} />
              <div className="min-w-0 leading-tight"><div className="truncate text-sm font-bold">{me.name}</div><div className="truncate text-xs text-arang-muted">{me.email || me.title}</div></div>
            </div>
            <div className="mx-1 mb-1 rounded-lg bg-canvas px-2.5 py-2 text-xs"><span className="text-arang-muted">Workspace</span><div className="truncate text-[13px] font-semibold">{workspace.name} · Paket {planLabel}</div></div>
            {isSuperAdmin && <MenuItem to={href.admin()} onClick={close} icon={<Shield size={15} />}>Panel Superadmin</MenuItem>}
            {can('anggota.view') && <MenuItem to={href.anggota} onClick={close} icon={<Users size={15} />}>Anggota tim</MenuItem>}
            {can('langganan.manage') && <MenuItem onClick={() => { close(); setModal('pricing'); }} icon={<Store size={15} />}>Kelola paket</MenuItem>}
            <MenuItem to={href.pengaturan} onClick={close} icon={<Settings size={15} />}>Pengaturan</MenuItem>
            <div className="my-1 border-t border-line-soft" />
            <MenuItem danger onClick={() => { close(); logout(); go(href.landing); }} icon={<LogOut size={15} />}>Keluar</MenuItem>
          </>
        )}
      </Dropdown>
    </header>
  );
};

/* ───────────────────────── Navigasi bawah (ponsel) ───────────────────────── */

const BottomNav: React.FC<{ route: Route; projectId?: string }> = ({ route, projectId }) => {
  const { projects, openCreateTask, notifications, me, canWorkProject } = useApp();
  const unread = notifications.filter((n) => n.userId === me.id && !n.read).length;
  const target = projectId ?? projects.find((p) => p.status === 'active')?.id ?? projects[0]?.id;
  const item = (to: string, label: string, active: boolean, icon: React.ReactNode, badge?: number) => (
    <a href={to} aria-current={active ? 'page' : undefined} className="relative flex w-[60px] flex-col items-center gap-1 text-[11px] font-semibold" style={{ color: active ? '#0B7A6B' : '#5B6670' }}>
      {icon}{label}
      {!!badge && <span className="absolute -top-0.5 right-2 rounded-full bg-kunyit px-1.5 text-[10px] font-bold" style={{ color: '#3D2A00' }}>{badge}</span>}
    </a>
  );
  return (
    <nav aria-label="Navigasi bawah" className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-line bg-white px-2 pb-[max(env(safe-area-inset-bottom),10px)] pt-2 md:hidden">
      {item(href.beranda, 'Beranda', route.page === 'beranda', <Home size={22} />)}
      {item(href.tugasSaya, 'Tugas', route.page === 'tugas-saya', <CheckSquare size={22} />)}
      {target && canWorkProject(target) && <button type="button" aria-label="Tambah tugas" onClick={() => openCreateTask({ projectId: target })} className="flex h-[52px] w-[52px] cursor-pointer items-center justify-center rounded-2xl border-0 bg-brand text-white shadow-md"><Plus size={26} /></button>}
      {item(href.inbox, 'Inbox', route.page === 'inbox', <Bell size={22} />, unread)}
      {target ? item(href.dashboard(target), 'Proyek', (route.page === 'dashboard' && !!route.projectId) || route.page === 'tugas', <Columns3 size={22} />) : null}
    </nav>
  );
};

/* ───────────────────────── Kerangka ───────────────────────── */

export const AppShell: React.FC<{ route: Route; children: React.ReactNode }> = ({ route, children }) => {
  const { timer, tasks, timerSeconds, stopTimer, setModal, projects } = useApp();
  const [open, setOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => readStoredFlag('rampung_sidebar_open', true));
  const [pickedProjectId, setPickedProjectId] = useState(() => readStoredProject());
  const toggleSidebar = () => setSidebarOpen((v) => { storeFlag('rampung_sidebar_open', !v); return !v; });
  const running = timer ? tasks.find((t) => t.id === timer.taskId) : null;

  // Proyek yang "aktif" untuk sidebar/topbar: dari route bila ada, lalu dari memori/aktif pertama.
  const routeProjectId = route.page === 'dashboard' ? route.projectId : route.page === 'tugas' ? tasks.find((t) => t.id === route.taskId)?.projectId : undefined;
  const routeProject = routeProjectId && projects.find((p) => p.id === routeProjectId) ? routeProjectId : undefined;
  const pickedValid = projects.some((p) => p.id === pickedProjectId);
  const fallbackProjectId = pickedValid ? pickedProjectId : (projects.find((p) => p.status === 'active')?.id ?? projects.find((p) => p.status !== 'completed')?.id ?? projects[0]?.id);
  const projectId = routeProject ?? fallbackProjectId;

  useEffect(() => {
    if (routeProject) {
      setPickedProjectId(routeProject);
      storeProjectFlag(routeProject);
    } else if (!pickedValid && fallbackProjectId) {
      setPickedProjectId(fallbackProjectId);
      storeProjectFlag(fallbackProjectId);
    }
  }, [routeProject, pickedValid, fallbackProjectId, projects.length]);

  // Pilih proyek dari dropdown topbar; ikuti URL dashboard proyek yang dipilih.
  const selectProject = (id: string) => {
    setPickedProjectId(id);
    storeProjectFlag(id);
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    const currentView = route.page === 'dashboard' ? route.view : undefined;
    const nextView = currentView && (currentView !== 'backlog' || target.enableSprints) ? currentView : 'kanban';
    go(href.dashboard(id, nextView));
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setModal('command');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [setModal]);

  return (
    <div className="flex min-h-screen bg-canvas">
      <button type="button" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:shadow-lg" onClick={() => document.getElementById('konten')?.focus()}>Lewati ke konten</button>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-arang/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[290px] max-w-[88vw] bg-white shadow-2xl"><Sidebar route={route} close={() => setOpen(false)} projectId={projectId} /></aside>
        </div>
      )}

      <aside
        id="sidebar-desktop"
        aria-label="Sidebar"
        aria-hidden={!sidebarOpen}
        className={`sticky top-0 z-30 hidden h-screen shrink-0 overflow-hidden border-r bg-[#FAFBF9] transition-[width,border-color] duration-300 ease-out motion-reduce:transition-none lg:block ${sidebarOpen ? 'w-[248px] border-line' : 'pointer-events-none w-0 border-transparent'}`}
      >
        <div className={`h-full w-[248px] transition-opacity duration-200 motion-reduce:transition-none ${sidebarOpen ? 'opacity-100' : 'opacity-0'}`}>
          <Sidebar route={route} close={() => undefined} projectId={projectId} />
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <TopBar route={route} openMenu={() => setOpen(true)} sidebarOpen={sidebarOpen} toggleSidebar={toggleSidebar} projectId={projectId} onSelectProject={selectProject} />
        {running && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-arang px-4 py-2 text-white sm:px-8" style={{ color: '#fff' }}>
            <span className="flex min-w-0 items-center gap-2.5 text-sm"><Zap size={15} color="#F2B33D" /><span className="truncate">Timer berjalan: <a href={href.tugas(running.id)} style={{ color: '#fff', fontWeight: 700 }}>{running.title}</a></span></span>
            <span className="flex items-center gap-3"><span className="tabular text-lg font-extrabold">{fmtClock(timerSeconds)}</span><button type="button" onClick={stopTimer} className="btn btn-kunyit btn-sm">Hentikan</button></span>
          </div>
        )}
        <main id="konten" tabIndex={-1} className="min-w-0 flex-1 pb-24 outline-none md:pb-0">{children}</main>
      </div>
      <BottomNav route={route} projectId={projectId} />
    </div>
  );
};
