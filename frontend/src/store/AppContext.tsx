import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import type {
  Activity, Attendance, AutomationRule, Client, Comment, Component, Deal, DealStage, Expense, Invoice, LeaveRequest,
  ModuleKey, Notification, Priority, Project, ProjectVersion, SavedFilter, Space, Sprint, SprintStatus, Task, TaskStatus, TimeEntry, User, Workspace,
} from '../types';
import { getPlanCatalog } from '../lib/plans';
import { addDays, buildTaskKeys, fmtClock, fmtDate, nextTaskNum, relDay, todayISO, uid, errMsg } from '../lib/format';
import { TEMPLATES } from '../lib/templates';
import type { TemplateTask } from '../lib/templates';
import { PLAN_RANK, STATUS, fieldLabel } from '../lib/meta';
import { ApiError, api, clearToken, getToken, setToken, setActiveWorkspace, storedWorkspace } from '../lib/api';
import type { ApiUser, ApiWorkspace, Change, IntegrationStatus, PullResult } from '../lib/api';
import { prepareAvatar } from '../lib/image';
import toast from 'react-hot-toast';

/** Kunci penyimpanan mode lokal lama; dibersihkan saat aplikasi dimuat. */
const LEGACY_LOCAL_KEY = 'rampung_v2';

interface Data {
  workspace: Workspace;
  members: User[];
  spaces: Space[];
  projects: Project[];
  sprints: Sprint[];
  components: Component[];
  versions: ProjectVersion[];
  savedFilters: SavedFilter[];
  tasks: Task[];
  comments: Comment[];
  activities: Activity[];
  notifications: Notification[];
  timeEntries: TimeEntry[];
  clients: Client[];
  deals: Deal[];
  invoices: Invoice[];
  expenses: Expense[];
  attendances: Attendance[];
  leaves: LeaveRequest[];
  automations: AutomationRule[];
  loggedIn: boolean;
}

/** Keadaan sebelum masuk: kosong. Semua data berasal dari server setelah login (tidak ada data contoh). */
const initial = (): Data => ({
  workspace: {
    id: 'ws-main', name: '', plan: 'gratis', planUntil: null, hourlyRate: 0, whatsappConnected: false, whatsappNumber: '',
    storageUsedMB: 0, storageMaxMB: 0,
    enabledModules: { timeTracking: false, crm: false, finance: false, sdm: false, integrations: false, aiAssistant: false },
  },
  members: [], spaces: [], projects: [], sprints: [], components: [], versions: [], savedFilters: [], tasks: [], comments: [], activities: [], notifications: [], timeEntries: [],
  clients: [], deals: [], invoices: [], expenses: [], attendances: [], leaves: [], automations: [],
  loggedIn: false,
});

const GUEST: User = { id: '', name: 'Tamu', shortName: 'Tamu', initials: '?', color: '#8A949B', email: '', role: 'member' };

export type SyncStatus = 'idle' | 'saving' | 'saved' | 'error';

const COLLECTIONS = ['workspace', 'members', 'spaces', 'projects', 'sprints', 'components', 'versions', 'savedFilters', 'tasks', 'comments', 'activities', 'notifications', 'timeEntries', 'clients', 'deals', 'invoices', 'expenses', 'attendances', 'leaves', 'automations'] as const;

/** key "koleksi|id" -> JSON record. Dipakai untuk mendeteksi record yang berubah. */
const snapshot = (d: Data) => {
  const m = new Map<string, string>();
  for (const c of COLLECTIONS) {
    const items = (c === 'workspace' ? [d.workspace] : d[c]) as { id: string }[];
    items.forEach((i) => m.set(`${c}|${i.id}`, JSON.stringify(i)));
  }
  return m;
};

const fromCollections = (c: Record<string, unknown[]>, acc?: ApiUser | null): Data => {
  const base = acc ? emptyData(acc) : initial();
  const out = { ...base, loggedIn: true } as Record<string, unknown>;
  for (const k of COLLECTIONS) {
    if (k === 'workspace') { if (c.workspace?.[0]) out.workspace = c.workspace[0]; }
    else if (c[k]) out[k] = c[k];
  }
  return out as unknown as Data;
};

const sameSnapshot = (a: Map<string, string>, b: Map<string, string> | null) => {
  if (!b || a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
};

const PALETTE = ['#B4530B', '#0B7A6B', '#1D5FA8', '#6B46C1', '#9A3F0B', '#0F9D8A'];
const FALLBACK_ROLE_TITLE: Record<string, string> = { owner: 'Pemilik', admin: 'Pengelola', member: 'Anggota', finance: 'Keuangan', viewer: 'Klien' };

const memberFromAccount = (acc: ApiUser, idx: number): User => {
  const parts = acc.name.trim().split(/\s+/);
  return {
    id: `u${acc.id}`, name: acc.name, shortName: parts[0], initials: (parts[0][0] + (parts[1]?.[0] ?? parts[0][1] ?? '')).toUpperCase(),
    color: PALETTE[idx % PALETTE.length], email: acc.email, role: acc.role,
    roleName: acc.role_name ?? FALLBACK_ROLE_TITLE[acc.role] ?? acc.role,
    title: acc.role_name ?? FALLBACK_ROLE_TITLE[acc.role] ?? 'Anggota',
  };
};

/** Workspace baru bersih: tidak ada data dummy/contoh */
const emptyData = (acc: ApiUser): Data => {
  const me = memberFromAccount(acc, 0);
  return {
    workspace: {
      id: 'ws-main',
      name: acc.workspace_name,
      plan: 'gratis',
      planUntil: null,
      hourlyRate: 0,
      whatsappConnected: false,
      whatsappNumber: '',
      storageUsedMB: 0,
      storageMaxMB: 1024,
      enabledModules: {
        crm: false,
        finance: false,
        timeTracking: false,
        sdm: false,
        integrations: false,
        aiAssistant: false,
      },
    },
    members: [me],
    spaces: [{ id: 'sp-1', name: 'Umum', description: 'Ruang kerja utama' }],
    projects: [],
    sprints: [],
    components: [],
    versions: [],
    savedFilters: [],
    tasks: [],
    comments: [],
    activities: [],
    notifications: [],
    timeEntries: [],
    clients: [],
    deals: [],
    invoices: [],
    expenses: [],
    attendances: [],
    leaves: [],
    automations: [],
    loggedIn: true,
  };
};

export interface Toast {
  id: number;
  title: string;
  body?: string;
  tone: 'info' | 'success' | 'wa' | 'error' | 'danger';
}

interface ActiveTimer {
  taskId: string;
  startedAt: number;
}

interface Ctx extends Data {
  users: User[];
  me: User;
  account: ApiUser | null;
  updateMember: (id: string, patch: Partial<User>) => void;
  removeMemberRecord: (id: string) => void;
  renameMe: (name: string) => Promise<void>;
  updateMyPhone: (phone: string) => void;
  /** Unggah foto profil (dipotong persegi & dikecilkan di browser). Melempar galat berisi pesan untuk pengguna. */
  setMyAvatar: (file: File) => Promise<void>;
  removeMyAvatar: () => Promise<void>;
  /** Banyak workspace: daftar yang diikuti, pindah di tab ini, buat baru, keluar, terima undangan. */
  workspaces: ApiWorkspace[];
  refreshWorkspaces: () => Promise<void>;
  switchWorkspace: (id: number) => Promise<boolean>;
  createWorkspace: (name: string) => Promise<boolean>;
  leaveWorkspace: () => Promise<boolean>;
  acceptInvite: (token: string) => Promise<void>;
  /** Status integrasi yang BENAR-BENAR aktif di server (null di mode lokal / sebelum dimuat). */
  integrations: IntegrationStatus | null;
  refreshIntegrations: () => Promise<void>;
  /** Tarik data terbaru dari server sekarang juga (mis. setelah webhook pembayaran). */
  refreshNow: () => void;
  user: (id: string) => User;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  notify: (title: string, body?: string, tone?: Toast['tone']) => void;

  // sesi
  mode: 'local' | 'server';
  booting: boolean;
  syncStatus: SyncStatus;
  loginServer: (email: string, password: string) => Promise<ApiUser>;
  loginGoogle: (params: { credential?: string; email?: string; name?: string; invite?: string }) => Promise<ApiUser>;
  registerServer: (name: string, email: string, password: string, invite?: string) => Promise<ApiUser>;
  resetPassword: (email: string, token: string, password: string) => Promise<void>;
  /** Apakah peran workspace saat ini memiliki kode izin tertentu (mis. "keuangan.manage"). */
  can: (code: string) => boolean;
  /** Daftar kode izin efektif workspace aktif (dari server). */
  permissions: string[];
  /** Peran efektif pengguna ini pada proyek (null = bukan anggota proyek). */
  projectRoleOf: (projectId: string) => import('../types').ProjectRole | null;
  /** Boleh mengerjakan tugas/komentar di proyek ini (izin workspace + bukan Penonton). */
  canWorkProject: (projectId: string) => boolean;
  /** Boleh mengubah pengaturan/menghapus proyek (izin workspace + Manajer). */
  canManageProject: (projectId: string) => boolean;
  /** Boleh menambah/mengubah peran anggota proyek (proyek.manage_members + Manajer). */
  canManageProjectMembers: (projectId: string) => boolean;
  isProjectViewer: (projectId: string) => boolean;
  logout: () => void;

  // task
  createTask: (t: Partial<Task> & { projectId: string; title: string }) => Task;
  /** Kunci tiket berurutan, mis. RTK-12. */
  taskKey: (taskId: string) => string;
  updateTask: (id: string, patch: Partial<Task>) => void;
  /** Pemilik/admin: semua tugas. Anggota: hanya buatannya sendiri (sama dengan aturan server). */
  canDeleteTask: (t: Task) => boolean;
  deleteTask: (id: string) => boolean;
  moveTask: (id: string, status: TaskStatus) => void;
  /** Ubah banyak tugas sekaligus (aksi massal); menghormati peran proyek dan batas WIP. */
  bulkUpdateTasks: (ids: string[], patch: Partial<Task>) => void;
  /** Hapus tugas yang boleh dihapus pengguna; mengembalikan jumlah yang terhapus. */
  bulkDeleteTasks: (ids: string[]) => number;
  toggleSubtask: (taskId: string, subId: string) => void;
  addSubtask: (taskId: string, title: string) => void;
  deleteSubtask: (taskId: string, subId: string) => void;
  addComment: (taskId: string, content: string) => void;
  addAttachment: (taskId: string, name: string, size: number, url?: string) => void;
  deleteAttachment: (taskId: string, attachmentId: string) => void;
  uploadAttachment: (taskId: string, file: File) => Promise<void>;

  // proyek
  /** null bila ditolak (mis. batas proyek aktif paket Gratis). */
  createProject: (p: Partial<Project> & { name: string }, template?: string | TemplateTask[]) => Project | null;
  updateProject: (id: string, patch: Partial<Project>) => void;
  /** Hanya pemilik/admin. Catatan jam kerja, pengeluaran, dan invoice tetap disimpan. */
  deleteProject: (id: string) => boolean;
  createSpace: (name: string) => string;
  updateSpace: (id: string, patch: { name?: string; description?: string }) => void;
  /** Proyek di dalamnya tetap ada dan pindah ke grup "Lainnya". */
  deleteSpace: (id: string) => void;

  // sprint & backlog (hanya Manajer proyek untuk kelola sprint)
  createSprint: (s: Omit<Sprint, 'id' | 'status' | 'createdBy'> & { status?: SprintStatus }) => Sprint | null;
  updateSprint: (id: string, patch: Partial<Sprint>) => void;
  deleteSprint: (id: string) => void;
  startSprint: (id: string) => boolean;
  completeSprint: (id: string) => void;

  // komponen & versi rilis (hanya Manajer proyek)
  createComponent: (c: Omit<Component, 'id'>) => Component | null;
  updateComponent: (id: string, patch: Partial<Component>) => void;
  deleteComponent: (id: string) => void;
  createVersion: (v: Omit<ProjectVersion, 'id'>) => ProjectVersion | null;
  updateVersion: (id: string, patch: Partial<ProjectVersion>) => void;
  deleteVersion: (id: string) => void;

  // filter tersimpan (menghormati peran proyek)
  createSavedFilter: (f: Omit<SavedFilter, 'id' | 'createdBy'>) => SavedFilter | null;
  updateSavedFilter: (id: string, patch: Partial<SavedFilter>) => void;
  deleteSavedFilter: (id: string) => void;

  // timer
  timer: ActiveTimer | null;
  timerSeconds: number;
  startTimer: (taskId: string) => void;
  stopTimer: () => void;
  addTimeEntry: (e: Omit<TimeEntry, 'id'>) => void;
  canEditTime: (e: TimeEntry) => boolean;
  updateTimeEntry: (id: string, patch: Partial<TimeEntry>) => void;
  deleteTimeEntry: (id: string) => void;

  // modul & paket
  toggleModule: (k: ModuleKey) => boolean;
  updateWorkspace: (patch: Partial<Workspace>) => void;
  canUseModule: (k: ModuleKey) => boolean;

  // crm
  addClient: (c: Omit<Client, 'id'>) => Client | null;
  updateClient: (id: string, patch: Partial<Client>) => void;
  /** false bila ditolak (bukan pemilik/admin, atau klien masih punya invoice). */
  deleteClient: (id: string) => boolean;
  createDeal: (d: Omit<Deal, 'id' | 'createdAt'>, newClient?: Omit<Client, 'id'>) => void;
  moveDeal: (id: string, stage: DealStage) => void;
  updateDeal: (id: string, patch: Partial<Deal>) => void;
  deleteDeal: (id: string) => void;

  // keuangan
  /** null bila nomor sudah dipakai. */
  createInvoice: (i: Omit<Invoice, 'id' | 'status' | 'billTo'>) => Invoice | null;
  updateInvoice: (id: string, patch: Partial<Invoice>) => boolean;
  setInvoiceStatus: (id: string, status: 'void' | 'unpaid') => void;
  /** Tandai lunas SECARA MANUAL (transfer/tunai). Pembayaran QRIS dilunasi oleh server lewat Midtrans, bukan lewat fungsi ini. */
  markInvoicePaid: (id: string) => void;
  addExpense: (e: Omit<Expense, 'id'>) => void;
  updateExpense: (id: string, patch: Partial<Expense>) => void;
  deleteExpense: (id: string) => void;

  // sdm
  checkIn: () => void;
  checkOut: () => void;
  addLeave: (l: Omit<LeaveRequest, 'id' | 'status' | 'userId'>) => void;
  decideLeave: (id: string, ok: boolean) => void;
  /** Pengaju selama masih menunggu; pemilik/admin kapan saja (sama dengan aturan server). */
  canCancelLeave: (l: LeaveRequest) => boolean;
  cancelLeave: (id: string) => void;

  // otomasi
  addAutomation: (r: Omit<AutomationRule, 'id' | 'runCount' | 'isActive'>) => void;
  toggleAutomation: (id: string) => void;
  deleteAutomation: (id: string) => void;

  // notifikasi
  markAllRead: () => void;
  markRead: (id: string) => void;

  // UI global
  createTaskOpen: { projectId?: string; status?: TaskStatus } | null;
  openCreateTask: (o?: { projectId?: string; status?: TaskStatus }) => void;
  closeCreateTask: () => void;
  modal: 'project' | 'pricing' | 'modules' | 'automation' | 'ai' | 'wa' | 'command' | null;
  setModal: (m: Ctx['modal']) => void;
}

const AppCtx = createContext<Ctx | null>(null);

export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp harus dipakai di dalam AppProvider');
  return c;
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setMode] = useState<'local' | 'server'>(() => (getToken() ? 'server' : 'local'));
  const [booting, setBooting] = useState(() => !!getToken());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const syncStatusRef = useRef<SyncStatus>('idle');
  syncStatusRef.current = syncStatus;
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const checkRef = useRef<(() => Promise<void>) | null>(null);
  const refreshNow = useCallback(() => { void checkRef.current?.(); }, []);
  const refreshIntegrations = useCallback(async () => {
    if (mode !== 'server') { setIntegrations(null); return; }
    try { setIntegrations(await api.integrationStatus()); } catch { /* biarkan status terakhir */ }
  }, [mode]);
  const [syncTick, setSyncTick] = useState(0);
  const synced = useRef<Map<string, string> | null>(null);
  const pushing = useRef(false);
  const revRef = useRef(0);
  /** Naik tiap kali workspace tab ini berganti: menghentikan kiriman/tarikan yang masih berjalan dari workspace lama. */
  const wsGen = useRef(0);
  const [account, setAccount] = useState<ApiUser | null>(null);
  const accountRef = useRef<ApiUser | null>(null);
  accountRef.current = account;
  const [workspaces, setWorkspaces] = useState<ApiWorkspace[]>([]);
  const [data, setData] = useState<Data>(initial);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [timer, setTimer] = useState<ActiveTimer | null>(null);
  const [now, setNow] = useState(Date.now());
  const [createTaskOpen, setCreateTaskOpen] = useState<Ctx['createTaskOpen']>(null);
  const [modal, setModal] = useState<Ctx['modal']>(null);
  const toastSeq = useRef(1);

  // Data hanya hidup di server; sisa data "mode lokal" versi lama di browser dibersihkan.
  useEffect(() => {
    try { localStorage.removeItem(LEGACY_LOCAL_KEY); } catch { /* penyimpanan dinonaktifkan */ }
  }, []);

  // Timer disimpan per akun di browser ini, jadi tetap berjalan walau halaman dimuat ulang atau dibuka di tab lain.
  const timerKey = account ? `rampung_timer_${account.id}` : null;
  const changeTimer = useCallback((t: ActiveTimer | null) => {
    setTimer(t);
    if (!timerKey) return;
    try {
      if (t) localStorage.setItem(timerKey, JSON.stringify(t));
      else localStorage.removeItem(timerKey);
    } catch { /* penyimpanan dinonaktifkan: timer hanya hidup di halaman ini */ }
  }, [timerKey]);
  useEffect(() => {
    const read = () => {
      try {
        const t = timerKey ? (JSON.parse(localStorage.getItem(timerKey) ?? 'null') as ActiveTimer | null) : null;
        setTimer(t && typeof t.taskId === 'string' && Number.isFinite(t.startedAt) && t.startedAt <= Date.now() ? t : null);
      } catch { setTimer(null); }
    };
    read();
    const onStorage = (e: StorageEvent) => { if (timerKey && e.key === timerKey) read(); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [timerKey]);
  // Tugasnya sudah dihapus orang lain: timer tidak punya tempat mencatat lagi.
  useEffect(() => {
    if (timer && data.loggedIn && !booting && !data.tasks.some((t) => t.id === timer.taskId)) changeTimer(null);
  }, [timer, data.loggedIn, data.tasks, booting, changeTimer]);

  useEffect(() => {
    if (!timer) return;
    setNow(Date.now());
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [timer]);

  const patch = useCallback((fn: (d: Data) => Partial<Data>) => setData((d) => ({ ...d, ...fn(d) })), []);

  const dismissToast = useCallback((_id: number) => { /* react-hot-toast handles dismissal */ }, []);
  const notify = useCallback((title: string, body?: string, tone: Toast['tone'] = 'info') => {
    const msg = body ? `${title} ${body}` : title;
    const t = tone as string;
    if (t === 'success') {
      toast.success(msg, { style: { background: '#0F9D8A', color: '#fff', fontWeight: 600 }, iconTheme: { primary: '#fff', secondary: '#0F9D8A' } });
    } else if (t === 'danger' || t === 'error') {
      toast.error(msg, { style: { background: '#DC2626', color: '#fff', fontWeight: 600 }, iconTheme: { primary: '#fff', secondary: '#DC2626' } });
    } else {
      toast(msg, { style: { background: '#1F2933', color: '#fff', fontWeight: 500 } });
    }
  }, []);

  const meId = account ? `u${account.id}` : '';
  const me: User = useMemo(() => {
    const m = data.members.find((u) => u.id === meId) ?? (account ? memberFromAccount(account, data.members.length) : GUEST);
    return account ? { ...m, role: account.role, roleName: account.role_name ?? m.roleName } : m;
  }, [data.members, meId, account]);
  const user = useCallback(
    (id: string): User => data.members.find((u) => u.id === id) ?? (id === 'system' ? { id, name: 'Rampung', shortName: 'Rampung', initials: 'R', color: '#0F9D8A', email: '', role: 'member' } : undefined) ?? { id, name: 'Anggota lama', shortName: 'Anggota lama', initials: '?', color: '#8A949B', email: '', role: 'member' },
    [data.members],
  );
  // Izin berasal dari server (peran workspace → daftar kode izin). Tidak ada pengecekan nama peran di UI.
  const permissionSet = useMemo(() => new Set(account?.permissions ?? []), [account]);
  const can = useCallback((code: string) => permissionSet.has(code), [permissionSet]);
  const requirePerm = useCallback((code: string, why = 'Peran Anda tidak memiliki izin untuk tindakan ini.') => {
    if (permissionSet.has(code)) return true;
    notify('Akses ditolak', why);
    return false;
  }, [permissionSet, notify]);

  // ---------- Peran tingkat proyek ----------
  const projectRoleOf = useCallback((projectId: string): import('../types').ProjectRole | null => {
    const p = data.projects.find((x) => x.id === projectId);
    if (!p) return null;
    if (p.myRole !== undefined) return p.myRole;
    if (me.role === 'owner' || (p.ownerId && p.ownerId === me.id)) return 'manager';
    if (Array.isArray(p.members) && p.members.length) return p.members.find((m) => m.userId === me.id)?.role ?? null;
    if (Array.isArray(p.memberIds) && p.memberIds.length) return p.memberIds.includes(me.id) ? 'member' : null;
    // Data lama tanpa informasi keanggotaan: perlakukan seperti sebelumnya (tidak dibatasi peran proyek).
    return 'manager';
  }, [data.projects, me.role, me.id]);
  const canWorkProject = useCallback(
    (projectId: string) => can('proyek.manage') && projectRoleOf(projectId) !== 'viewer',
    [can, projectRoleOf],
  );
  const canManageProject = useCallback((projectId: string) => {
    const role = projectRoleOf(projectId);
    return can('proyek.manage') && (role === null || role === 'manager');
  }, [can, projectRoleOf]);
  const canManageProjectMembers = useCallback((projectId: string) => {
    const role = projectRoleOf(projectId);
    return can('proyek.manage_members') && (role === null || role === 'manager');
  }, [can, projectRoleOf]);
  const isProjectViewer = useCallback((projectId: string) => projectRoleOf(projectId) === 'viewer', [projectRoleOf]);

  // ---------- Sinkronisasi dengan server ----------
  const applyPull = useCallback((res: PullResult, acc: ApiUser) => {
    revRef.current = res.rev;
    // Peran/izin bisa diubah pengelola saat layar ini terbuka; hak tampilan mengikuti data terbaru dari server.
    if (res.role || res.permissions) {
      acc = {
        ...acc,
        ...(res.role ? { role: res.role } : {}),
        ...(res.roleName ? { role_name: res.roleName } : {}),
        ...(res.permissions ? { permissions: res.permissions } : {}),
      };
    }
    setAccount(acc);
    if (res.empty) {
      // Workspace baru bersih (tanpa data dummy/contoh)
      synced.current = new Map();
      setData(emptyData(acc));
    } else {
      let d = fromCollections(res.collections, acc);
      synced.current = snapshot(d);
      if (!d.members.some((m) => m.id === `u${acc.id}`)) {
        d = { ...d, members: [memberFromAccount(acc, d.members.length), ...d.members] };
      }
      setData(d);
    }
    setSyncStatus('saved');
  }, []);

  const forceLogout = useCallback((msg?: string) => {
    clearToken();
    setActiveWorkspace(null);
    synced.current = null;
    setMode('local');
    setAccount(null);
    setData(initial());
    if (msg) notify('Sesi berakhir', msg);
  }, [notify]);

  // Pulihkan sesi saat halaman dibuka.
  useEffect(() => {
    if (!getToken()) return;
    let alive = true;
    (async () => {
      try {
        setActiveWorkspace(storedWorkspace());
        const load = () => Promise.all([api.me(), api.pull()]);
        let got: Awaited<ReturnType<typeof load>>;
        try {
          got = await load();
        } catch (e) {
          if (!(e instanceof ApiError && e.code === 'NO_WORKSPACE')) throw e;
          setActiveWorkspace(null);
          got = await load();
        }
        if (alive) applyPull(got[1], got[0].user);
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 401) forceLogout('Silakan masuk lagi.');
        else {
          setSyncStatus('error');
          notify('Server tidak terjangkau', 'Nyalakan backend lalu muat ulang halaman.');
        }
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Peringatkan sebelum menutup/memuat ulang bila masih ada perubahan yang belum sampai ke server.
  useEffect(() => {
    if (mode !== 'server') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (syncStatusRef.current === 'saving' || syncStatusRef.current === 'error') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [mode]);

  // Kirim perubahan ke server (debounce), hanya record yang berubah.
  useEffect(() => {
    if (mode !== 'server' || !synced.current || !data.loggedIn || pushing.current) return;
    // Tandai "menyimpan" SEKARANG, bukan setelah jeda debounce, agar lencana status tidak berbohong
    // dan peringatan sebelum menutup halaman bekerja selama perubahan belum sampai ke server.
    if (!sameSnapshot(snapshot(data), synced.current)) setSyncStatus((s) => (s === 'error' ? s : 'saving'));
    const gen = wsGen.current;
    const h = setTimeout(async () => {
      if (gen !== wsGen.current) return;
      const next = snapshot(data);
      const prev = synced.current;
      if (!prev) return;
      const changes: Change[] = [];
      next.forEach((json, key) => { if (prev.get(key) !== json) { const [c, id] = key.split('|'); changes.push({ c, id, data: JSON.parse(json) }); } });
      prev.forEach((_, key) => { if (!next.has(key)) { const [c, id] = key.split('|'); changes.push({ c, id, data: null }); } });
      if (!changes.length) { setSyncStatus('saved'); return; }
      pushing.current = true;
      setSyncStatus('saving');
      try {
        let last = { rev: revRef.current, prev: revRef.current };
        for (let i = 0; i < changes.length; i += 500) {
          if (gen !== wsGen.current) return;
          last = await api.push(changes.slice(i, i + 500));
        }
        if (gen !== wsGen.current) return;
        // Jika anggota lain menulis di antara, biarkan rev lama agar polling menarik perubahan mereka.
        if (last.prev === revRef.current) revRef.current = last.rev;
        synced.current = next;
        setSyncStatus('saved');
      } catch (e) {
        if (gen !== wsGen.current || (e instanceof ApiError && e.code === 'NO_WORKSPACE')) { /* ditangani perpindahan workspace */ }
        else if (e instanceof ApiError && e.status === 401) forceLogout('Silakan masuk lagi.');
        else if (e instanceof ApiError && e.status === 403) {
          // Server menolak karena izin: kembalikan data ke versi server.
          notify('Perubahan dibatalkan', e.message);
          try { if (accountRef.current) applyPull(await api.pull(), accountRef.current); } catch { setSyncStatus('error'); }
        } else { setSyncStatus('error'); setTimeout(() => setSyncTick((t) => t + 1), 8000); }
      } finally {
        pushing.current = false;
        setSyncTick((t) => t + 1);
      }
    }, 700);
    return () => clearTimeout(h);
  }, [data, mode, syncTick, forceLogout, applyPull, notify]);

  // Tarik pembaruan dari anggota lain (cek revisi tiap 8 detik, tarik hanya jika berubah & tidak ada perubahan lokal tertunda).
  const dataRef = useRef(data);
  dataRef.current = data;
  useEffect(() => {
    if (mode !== 'server' || !data.loggedIn) return;
    const check = async () => {
      if (pushing.current || document.hidden || !accountRef.current) return;
      const gen = wsGen.current;
      try {
        const { rev } = await api.rev();
        if (gen !== wsGen.current) return;
        if (rev === revRef.current) return;
        if (!sameSnapshot(snapshot(dataRef.current), synced.current)) return; // ada perubahan lokal yang belum terkirim
        const res = await api.pull();
        if (gen !== wsGen.current || pushing.current || !sameSnapshot(snapshot(dataRef.current), synced.current)) return;
        applyPull(res, accountRef.current);
        notify('Data diperbarui', 'Ada perubahan dari anggota tim.');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) forceLogout('Silakan masuk lagi.');
      }
    };
    checkRef.current = check;
    const i = setInterval(check, 8000);
    const onVis = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', onVis); checkRef.current = null; };
  }, [mode, data.loggedIn, applyPull, notify, forceLogout]);

  useEffect(() => {
    if (mode === 'server' && data.loggedIn) void refreshIntegrations();
    else setIntegrations(null);
  }, [mode, data.loggedIn, refreshIntegrations, account?.workspace_id]);

  // ---------- Banyak workspace ----------
  const refreshWorkspaces = useCallback(async () => {
    try { setWorkspaces((await api.workspaces()).workspaces); } catch { /* biarkan daftar terakhir */ }
  }, []);
  useEffect(() => {
    if (mode === 'server' && account) void refreshWorkspaces();
    else setWorkspaces([]);
  }, [mode, account?.id, account?.workspace_id, account?.role, refreshWorkspaces]); // eslint-disable-line react-hooks/exhaustive-deps

  const openWorkspace = useCallback(async (id: number | null) => {
    wsGen.current++;
    synced.current = null;
    setActiveWorkspace(id);
    const [{ user: u }, res] = await Promise.all([api.me(), api.pull()]);
    setCreateTaskOpen(null);
    setModal(null);
    applyPull(res, u);
  }, [applyPull]);

  const switchWorkspace: Ctx['switchWorkspace'] = useCallback(async (id) => {
    if (id === accountRef.current?.workspace_id) return true;
    if (pushing.current || (synced.current && !sameSnapshot(snapshot(dataRef.current), synced.current))) {
      notify('Tunggu sebentar', 'Perubahan terakhir masih disimpan. Coba lagi beberapa detik lagi.');
      return false;
    }
    const before = accountRef.current?.workspace_id ?? null;
    try {
      await openWorkspace(id);
      void api.setDefaultWorkspace(id).catch(() => undefined);
      return true;
    } catch (e) {
      notify('Gagal membuka workspace', errMsg(e));
      try { await openWorkspace(before); } catch { /* biarkan */ }
      return false;
    }
  }, [openWorkspace, notify]);

  const losing = useRef(false);
  useEffect(() => {
    const onLost = async () => {
      if (losing.current || !accountRef.current) return;
      losing.current = true;
      notify('Akses ke workspace ini sudah berakhir', `Anda tidak lagi menjadi anggota ${accountRef.current.workspace_name}.`);
      try { await openWorkspace(null); } catch { forceLogout('Silakan masuk lagi.'); } finally { losing.current = false; }
    };
    window.addEventListener('rampung:no-workspace', onLost);
    return () => window.removeEventListener('rampung:no-workspace', onLost);
  }, [openWorkspace, notify, forceLogout]);

  const enterServer = useCallback(async (call: () => Promise<{ token: string; user: ApiUser }>) => {
    const r = await call();
    setToken(r.token);
    setActiveWorkspace(r.user.workspace_id);
    wsGen.current++;
    setMode('server');
    try {
      applyPull(await api.pull(), r.user);
    } catch (e) {
      clearToken();
      setMode('local');
      throw e;
    }
    return r.user;
  }, [applyPull]);

  const log = (d: Data, text: string, taskId?: string, projectId?: string, meta?: Activity['meta']): Activity[] => [
    { id: uid('a'), userId: me.id, text, taskId, projectId, ...(meta ? { meta } : {}), createdAt: new Date().toISOString() },
    ...d.activities,
  ].slice(0, 60);

  /** Bidang diskret yang dicatat sebagai riwayat terstruktur (bukan judul/deskripsi yang diketik per huruf). */
  const STRUCTURED_FIELDS: (keyof Task)[] = ['status', 'priority', 'assigneeId', 'dueDate', 'startDate', 'type', 'epicId', 'sprintId', 'projectId', 'label', 'isMilestone', 'estimatedHours', 'storyPoints', 'componentId', 'fixVersionId'];

  /** Hitung batas WIP proyek untuk hasil akhir setelah perubahan tugas yang diberikan. */
  const wipConflict = (d: Data, changes: Map<string, Partial<Task>>): string | null => {
    const next = d.tasks.map((t) => (changes.has(t.id) ? { ...t, ...changes.get(t.id)! } : t));
    const touched = new Set<string>();
    changes.forEach((p, id) => {
      const cur = d.tasks.find((t) => t.id === id);
      if (!cur) return;
      if (p.status !== undefined || p.projectId !== undefined) {
        touched.add(p.projectId ?? cur.projectId);
        if (cur.projectId !== (p.projectId ?? cur.projectId)) touched.add(cur.projectId);
      }
    });
    for (const pid of touched) {
      const project = d.projects.find((p) => p.id === pid);
      const limits = project?.wipLimits ?? {};
      for (const status of Object.keys(limits) as TaskStatus[]) {
        const limit = Number(limits[status]);
        if (!Number.isInteger(limit) || limit <= 0) continue;
        const count = next.filter((t) => t.projectId === pid && t.status === status).length;
        if (count > limit) return `Batas WIP status ${STATUS[status]?.label ?? status} (${limit}) tercapai.`;
      }
    }
    return null;
  };

  const canUseModule = useCallback(
    (k: ModuleKey) => {
      const need = k === 'integrations' || k === 'aiAssistant' ? 'bisnis' : 'pro';
      return PLAN_RANK[data.workspace.plan] >= PLAN_RANK[need];
    },
    [data.workspace.plan],
  );

  // ---------- Task ----------
  const keys = useMemo(() => buildTaskKeys(data.tasks, data.projects), [data.tasks, data.projects]);
  const taskKey = useCallback((id: string) => keys.get(id) ?? 'TGS-?', [keys]);

  const createTask: Ctx['createTask'] = (t) => {
    const nowIso = new Date().toISOString();
    const full: Task = {
      id: uid('t'), description: '', status: 'todo', priority: 'medium', assigneeId: me.id, watcherIds: [], label: '',
      type: 'task', epicId: '', sprintId: '', componentId: '', fixVersionId: '',
      startDate: todayISO(), dueDate: relDay(3), loggedSeconds: 0, subtasks: [], dependencies: [], attachments: [],
      createdBy: me.id, createdAt: nowIso, updatedAt: nowIso, ...t,
    };
    patch((d) => {
      const notifs = full.assigneeId !== me.id
        ? [{ id: uid('n'), userId: full.assigneeId, actorId: me.id, kind: 'assign' as const, text: `menugaskan kamu ke "${full.title}"`, taskId: full.id, read: false, createdAt: nowIso }, ...d.notifications]
        : d.notifications;
      // Nomor dihitung dari data terbaru di dalam patch, agar beberapa tugas yang dibuat sekaligus tidak kembar.
      return { tasks: [{ ...full, num: full.num ?? nextTaskNum(d.tasks, full.projectId) }, ...d.tasks], notifications: notifs, activities: log(d, `membuat tugas "${full.title}"`, full.id, full.projectId) };
    });
    notify('Tugas dibuat', `"${full.title}" ditambahkan ke proyek.`, 'success');
    rulesFor(full, 'task_created').forEach((r) => { void runAutomation(r, full, full.status); });
    return full;
  };

  const updateTask: Ctx['updateTask'] = (id, p) => {
    const cur = data.tasks.find((t) => t.id === id);
    if (!cur) return;
    const nowIso = new Date().toISOString();
    const diffs = STRUCTURED_FIELDS
      .filter((k) => (p as Record<string, unknown>)[k] !== undefined && (p as Record<string, unknown>)[k] !== (cur as unknown as Record<string, unknown>)[k])
      .map((k) => ({ field: String(k), from: (cur as unknown as Record<string, unknown>)[k], to: (p as Record<string, unknown>)[k] }));
    // Perubahan status lewat jalur ini tetap dihormati untuk completedAt.
    patch((d) => ({
      tasks: d.tasks.map((t) => (t.id === id ? {
        ...t, ...p, updatedAt: nowIso,
        ...(p.status === 'done' ? { completedAt: nowIso } : p.status !== undefined ? { completedAt: undefined } : {}),
      } : t)),
      ...(diffs.length ? {
        activities: [
          ...diffs.map((df) => ({
            id: uid('a'), userId: me.id, text: `mengubah ${fieldLabel(df.field)} tugas "${p.title ?? cur.title}"`,
            taskId: id, projectId: p.projectId ?? cur.projectId, meta: { field: df.field, from: df.from, to: df.to }, createdAt: nowIso,
          })),
          ...d.activities,
        ].slice(0, 60),
      } : {}),
    }));
    const next: Task = { ...cur, ...p };
    if (p.priority !== undefined && p.priority !== cur.priority) rulesFor(next, 'priority_changed').forEach((r) => { void runAutomation(r, next, next.status); });
    if (p.assigneeId !== undefined && p.assigneeId !== cur.assigneeId) rulesFor(next, 'assignee_changed').forEach((r) => { void runAutomation(r, next, next.status); });
    if (p.status !== undefined && p.status !== cur.status) rulesFor(next, 'status_changed', next.status).forEach((r) => { void runAutomation(r, next, next.status); });
  };

  const canDeleteTask: Ctx['canDeleteTask'] = (t) => can('tugas.delete_any') || (can('proyek.manage') && t.createdBy === me.id);

  const deleteTask: Ctx['deleteTask'] = (id) => {
    const t = data.tasks.find((x) => x.id === id);
    if (!t) return false;
    if (!canDeleteTask(t)) {
      notify('Tidak bisa menghapus tugas ini', 'Anggota hanya boleh menghapus tugas buatannya sendiri. Minta Pemilik atau Pengelola.');
      return false;
    }
    if (timer?.taskId === id) stopTimer(); // jam kerjanya tetap tercatat
    patch((d) => ({ tasks: d.tasks.filter((t) => t.id !== id).map((t) => ({ ...t, dependencies: t.dependencies.filter((x) => x !== id) })) }));
    notify('Tugas dihapus');
    return true;
  };

  const bumpRun = (ruleId: string) =>
    patch((d) => ({ automations: d.automations.map((a) => (a.id === ruleId ? { ...a, runCount: a.runCount + 1 } : a)) }));

  /** Apakah aturan otomasi berlaku untuk tugas ini (proyek aturan + kondisi prioritas/jenis/proyek). */
  const matchesAutomation = (r: AutomationRule, task: Task): boolean => {
    if (!r.isActive) return false;
    if (r.projectId && r.projectId !== task.projectId) return false;
    const c = r.condition;
    if (c) {
      if (c.projectId && c.projectId !== task.projectId) return false;
      if (c.priority && c.priority !== task.priority) return false;
      if (c.type && c.type !== task.type) return false;
    }
    return true;
  };

  const rulesFor = (task: Task, trigger: AutomationRule['trigger'], status?: TaskStatus): AutomationRule[] =>
    data.automations.filter((a) => (
      a.trigger === trigger
      && matchesAutomation(a, task)
      && (trigger !== 'status_changed' || !status || !a.triggerValue || a.triggerValue === status)
    ));

  /** Menjalankan satu aturan otomasi dan melaporkan hasilnya apa adanya. runCount hanya naik jika aksinya benar-benar terjadi. */
  const runAutomation = async (r: AutomationRule, task: Task, status: TaskStatus) => {
    const project = data.projects.find((p) => p.id === task.projectId);
    const label = STATUS[status].label;
    const skip = (why: string) => notify(`Otomasi dilewati: ${r.name}`, why);

    if (r.action === 'set_priority_high' || r.action === 'set_priority') {
      const priority: Priority = r.action === 'set_priority' && (r.actionValue === 'low' || r.actionValue === 'medium' || r.actionValue === 'high')
        ? r.actionValue
        : 'high';
      patch((d) => ({ tasks: d.tasks.map((t) => (t.id === task.id ? { ...t, priority, updatedAt: new Date().toISOString() } : t)) }));
      notify(`Otomasi berjalan: ${r.name}`, `Prioritas "${task.title}" diatur ke ${priority === 'high' ? 'Tinggi' : priority === 'medium' ? 'Sedang' : 'Rendah'}.`);
      if (can('otomasi.manage')) bumpRun(r.id);
      return;
    }
    if (r.action === 'set_status') {
      const ws = r.actionValue;
      if (ws !== 'todo' && ws !== 'in_progress' && ws !== 'review' && ws !== 'done') return skip('Nilai status aksi otomasi tidak valid.');
      const nowIso = new Date().toISOString();
      patch((d) => ({
        tasks: d.tasks.map((t) => (t.id === task.id ? {
          ...t, status: ws, updatedAt: nowIso,
          ...(ws === 'done' ? { completedAt: nowIso } : { completedAt: undefined }),
        } : t)),
      }));
      notify(`Otomasi berjalan: ${r.name}`, `Status "${task.title}" diatur ke ${STATUS[ws].label}.`);
      if (can('otomasi.manage')) bumpRun(r.id);
      return;
    }
    if (r.action === 'notify_assignee') {
      if (task.assigneeId === me.id) return skip('Anda sendiri penanggung jawabnya, jadi tidak ada yang perlu diberi tahu.');
      patch((d) => ({
        notifications: task.assigneeId
          ? [{ id: uid('n'), userId: task.assigneeId, actorId: me.id, kind: 'status' as const, text: `Otomasi "${r.name}" untuk "${task.title}"`, taskId: task.id, read: false, createdAt: new Date().toISOString() }, ...d.notifications]
          : d.notifications,
      }));
      notify(`Otomasi berjalan: ${r.name}`, `${user(task.assigneeId).shortName} diberi tahu lewat inbox.`);
      if (can('otomasi.manage')) bumpRun(r.id);
      return;
    }

    // notify_whatsapp (ke penanggung jawab) dan notify_client (ke klien proyek): kirim sungguhan atau lewati dengan alasan jelas.
    if (!can('integrasi.send')) return skip('Pesan WhatsApp hanya dikirim bila peran Anda memiliki izin integrasi.');
    if (mode !== 'server' || !integrations?.whatsapp.configured) return skip('WhatsApp belum dikonfigurasi di server.');

    let phone: string | undefined;
    let text: string;
    if (r.action === 'notify_client') {
      const c = data.clients.find((x) => x.id === project?.clientId);
      if (!c) return skip('Proyek ini belum punya klien.');
      phone = c.phone;
      if (!phone) return skip(`Klien ${c.company} belum punya nomor telepon.`);
      text = `Halo ${c.contact || c.company}, tugas "${task.title}" pada proyek ${project?.name ?? ''} kini berstatus ${label}.`;
    } else {
      const a = user(task.assigneeId);
      phone = a.phone;
      if (!phone) return skip(`${a.shortName} belum mengisi nomor WhatsApp (Pengaturan → Profil).`);
      text = `Rampung: tugas "${task.title}"${project ? ` (${project.shortName})` : ''} kini berstatus ${label}.`;
    }
    try {
      const res = await api.sendWhatsApp({ phone, message: text });
      notify(`Otomasi berjalan: ${r.name}`, `Pesan diterima WhatsApp untuk ${res.to}.`, 'wa');
      bumpRun(r.id);
    } catch (e) {
      notify(`Otomasi gagal: ${r.name}`, errMsg(e));
    }
  };

  const moveTask: Ctx['moveTask'] = (id, status) => {
    const cur = data.tasks.find((t) => t.id === id);
    if (!cur || cur.status === status) return;
    if (status === 'done') {
      const blockers = cur.dependencies.map((id) => data.tasks.find((t) => t.id === id)).filter((t): t is Task => !!t && t.status !== 'done');
      if (blockers.length) {
        notify('Belum bisa diselesaikan', `Selesaikan dulu: ${blockers.map((b) => `"${b.title}"`).join(', ')}.`);
        return;
      }
    }
    const wipErr = wipConflict(data, new Map([[id, { status }]]));
    if (wipErr) {
      notify('Batas WIP tercapai', wipErr);
      return;
    }
    const nowIso = new Date().toISOString();
    const next: Task = { ...cur, status, updatedAt: nowIso, completedAt: status === 'done' ? nowIso : undefined };
    const rules = rulesFor(next, 'status_changed', status);
    patch((d) => ({
      tasks: d.tasks.map((t) => (t.id === id ? { ...t, status, updatedAt: nowIso, completedAt: status === 'done' ? nowIso : undefined } : t)),
      activities: log(d, `memindahkan "${cur.title}" ke ${STATUS[status].label}`, id, cur.projectId, { field: 'status', from: cur.status, to: status }),
      notifications: cur.assigneeId !== me.id
        ? [{ id: uid('n'), userId: cur.assigneeId, actorId: me.id, kind: 'status' as const, text: `memindahkan "${cur.title}" ke ${STATUS[status].label}`, taskId: id, read: false, createdAt: nowIso }, ...d.notifications]
        : d.notifications,
    }));
    if (status === 'done') {
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.65 }, colors: ['#0F9D8A', '#F2B33D', '#0B7A6B', '#1D5FA8'] });
      notify('Rampung!', `"${cur.title}" selesai tuntas.`, 'success');
    }
    rules.forEach((r) => { void runAutomation(r, next, status); });
  };

  const bulkUpdateTasks: Ctx['bulkUpdateTasks'] = (ids, p) => {
    const idSet = new Set(ids);
    const targets = data.tasks.filter((t) => idSet.has(t.id));
    if (!targets.length) return;
    const forbidden = targets.find((t) => !canWorkProject(t.projectId));
    if (forbidden) {
      notify('Akses ditolak', 'Anda hanya dapat membaca di proyek ini.');
      return;
    }
    if (p.status !== undefined || p.projectId !== undefined) {
      const err = wipConflict(data, new Map(targets.map((t) => [t.id, p])));
      if (err) {
        notify('Batas WIP tercapai', err);
        return;
      }
    }
    const nowIso = new Date().toISOString();
    patch((d) => {
      const acts: Activity[] = [];
      for (const t of targets) {
        for (const k of STRUCTURED_FIELDS) {
          const to = (p as Record<string, unknown>)[k];
          if (to === undefined || to === (t as unknown as Record<string, unknown>)[k]) continue;
          acts.push({
            id: uid('a'), userId: me.id, text: `mengubah ${fieldLabel(String(k))} tugas "${t.title}"`,
            taskId: t.id, projectId: p.projectId ?? t.projectId, meta: { field: String(k), from: (t as unknown as Record<string, unknown>)[k], to }, createdAt: nowIso,
          });
        }
      }
      return {
        tasks: d.tasks.map((t) => (idSet.has(t.id) ? {
          ...t, ...p, updatedAt: nowIso,
          ...(p.status === 'done' ? { completedAt: nowIso } : p.status !== undefined ? { completedAt: undefined } : {}),
        } : t)),
        ...(acts.length ? { activities: [...acts, ...d.activities].slice(0, 60) } : {}),
      };
    });
    notify('Tugas diperbarui', `${targets.length} tugas diubah.`, 'success');
    for (const t of targets) {
      const next: Task = { ...t, ...p };
      if (p.priority !== undefined && p.priority !== t.priority) rulesFor(next, 'priority_changed').forEach((r) => { void runAutomation(r, next, next.status); });
      if (p.assigneeId !== undefined && p.assigneeId !== t.assigneeId) rulesFor(next, 'assignee_changed').forEach((r) => { void runAutomation(r, next, next.status); });
      if (p.status !== undefined && p.status !== t.status) rulesFor(next, 'status_changed', p.status).forEach((r) => { void runAutomation(r, next, next.status); });
    }
  };

  const bulkDeleteTasks: Ctx['bulkDeleteTasks'] = (ids) => {
    const idSet = new Set(ids);
    const targets = data.tasks.filter((t) => idSet.has(t.id) && canWorkProject(t.projectId) && canDeleteTask(t));
    if (!targets.length) {
      notify('Tidak bisa menghapus tugas', 'Tidak ada tugas terpilih yang boleh Anda hapus.');
      return 0;
    }
    const gone = new Set(targets.map((t) => t.id));
    if (timer && gone.has(timer.taskId)) stopTimer();
    patch((d) => ({
      tasks: d.tasks.filter((t) => !gone.has(t.id)).map((t) => ({
        ...t,
        dependencies: t.dependencies.filter((x) => !gone.has(x)),
      })),
      activities: log(d, `menghapus ${targets.length} tugas`, undefined, targets[0]?.projectId),
    }));
    notify('Tugas dihapus', `${targets.length} tugas dihapus.`, 'success');
    return targets.length;
  };

  const toggleSubtask: Ctx['toggleSubtask'] = (taskId, subId) =>
    patch((d) => ({
      tasks: d.tasks.map((t) => (t.id === taskId ? { ...t, subtasks: t.subtasks.map((s) => (s.id === subId ? { ...s, completed: !s.completed } : s)) } : t)),
    }));

  const addSubtask: Ctx['addSubtask'] = (taskId, title) =>
    patch((d) => ({
      tasks: d.tasks.map((t) => (t.id === taskId ? { ...t, subtasks: [...t.subtasks, { id: uid('st'), title, completed: false, assigneeId: t.assigneeId }] } : t)),
    }));

  const deleteSubtask: Ctx['deleteSubtask'] = (taskId, subId) =>
    patch((d) => ({
      tasks: d.tasks.map((t) => (t.id === taskId ? { ...t, subtasks: t.subtasks.filter((s) => s.id !== subId) } : t)),
    }));

  const addComment: Ctx['addComment'] = (taskId, content) => {
    const t = data.tasks.find((x) => x.id === taskId);
    const nowIso = new Date().toISOString();
    const mentioned = data.members.filter((u) => u.id !== me.id && content.toLowerCase().includes('@' + u.shortName.toLowerCase()));
    patch((d) => ({
      comments: [...d.comments, { id: uid('c'), taskId, userId: me.id, content, createdAt: nowIso }],
      notifications: [
        ...mentioned.map((u) => ({ id: uid('n'), userId: u.id, actorId: me.id, kind: 'mention' as const, text: `menyebut kamu di "${t?.title}"`, taskId, read: false, createdAt: nowIso })),
        ...d.notifications,
      ],
      activities: log(d, `berkomentar di "${t?.title}"`, taskId, t?.projectId),
    }));
    mentioned.forEach((u) => notify(`${u.shortName} disebut`, 'Notifikasi dikirim ke inbox.', 'info'));
    if (t) rulesFor(t, 'comment_added').forEach((r) => { void runAutomation(r, t, t.status); });
  };

  const addAttachment: Ctx['addAttachment'] = (taskId, name, size, url) =>
    patch((d) => ({
      tasks: d.tasks.map((t) =>
        t.id === taskId
          ? { ...t, attachments: [...t.attachments, { id: uid('att'), name, size: size > 1e6 ? `${(size / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(size / 1e3))} KB`, url, uploadedAt: new Date().toISOString() }] }
          : t,
      ),
    }));

  const deleteAttachment: Ctx['deleteAttachment'] = (taskId, attachmentId) =>
    patch((d) => ({
      tasks: d.tasks.map((t) =>
        t.id === taskId ? { ...t, attachments: t.attachments.filter((a) => a.id !== attachmentId) } : t
      ),
    }));

  const uploadAttachment: Ctx['uploadAttachment'] = async (taskId, file) => {
    if (mode === 'server') {
      try {
        notify('Mengunggah berkas...', file.name);
        const res = await api.uploadFile(file);
        addAttachment(taskId, file.name, file.size, res.url);
        notify('Berkas terunggah', file.name, 'success');
        return;
      } catch (err) {
        notify('Gagal mengunggah', errMsg(err, 'Gagal menyimpan ke server'));
        return; // berkas tidak tersimpan, jadi jangan tampil sebagai lampiran
      }
    }
    addAttachment(taskId, file.name, file.size);
  };

  // ---------- Proyek ----------
  const createProject: Ctx['createProject'] = (p, template) => {
    if (!requirePerm('proyek.manage', 'Peran Anda tidak dapat membuat proyek.')) return null;
    // Sama dengan batas di server (diatur Superadmin); server tetap menjadi penentu akhir.
    const maxProjects = getPlanCatalog().plans.find((x) => x.key === data.workspace.plan)?.limits.activeProjects ?? null;
    if (maxProjects !== null && data.projects.filter((x) => x.status !== 'completed').length >= maxProjects) {
      notify('Batas paket tercapai', `Paket Anda maksimal ${maxProjects} proyek aktif. Selesaikan proyek lain atau tingkatkan paket.`);
      setModal('pricing');
      return null;
    }
    // Proyek selalu punya space yang benar-benar ada; bila workspace belum punya space, dibuatkan "Umum".
    // Ditentukan di dalam patch agar space yang baru dibuat pada klik yang sama ikut terhitung.
    const defaultSpace = { id: uid('sp'), name: 'Umum', description: 'Ruang kerja utama' };
    const full: Project = {
      id: uid('p'), shortName: p.name, description: '', budget: 0, spent: 0,
      startDate: todayISO(), dueDate: relDay(30), status: 'active', docsContent: `# ${p.name}\n\nCatatan dan dokumentasi proyek.`,
      memberIds: [me.id], ownerId: me.id, members: [{ userId: me.id, role: 'manager' }], myRole: 'manager',
      clientPortalEnabled: false, enableEpics: false, enableSprints: false, boardSwimlane: 'none', wipLimits: {}, ...p,
      spaceId: p.spaceId || '',
    };
    const tplTasks = Array.isArray(template) ? template : TEMPLATES.find((x) => x.key === template)?.tasks ?? [];
    const nowIso = new Date().toISOString();
    const fromTemplate: Task[] = tplTasks.map((t) => ({
      id: uid('t'), projectId: full.id, title: t.title, description: '', status: 'todo', priority: t.priority, assigneeId: me.id, watcherIds: [], label: t.label,
      type: 'task', epicId: '', sprintId: '', componentId: '', fixVersionId: '',
      startDate: addDays(full.startDate, t.startDay), dueDate: addDays(full.startDate, t.endDay), isMilestone: t.milestone, loggedSeconds: 0,
      subtasks: (t.subtasks ?? []).map((title) => ({ id: uid('st'), title, completed: false, assigneeId: me.id })),
      dependencies: [], attachments: [], createdBy: me.id, createdAt: nowIso, updatedAt: nowIso,
    }));
    // Rantai dependensi sederhana: tiap tugas non-milestone menunggu tugas sebelumnya yang berakhir lebih dulu.
    fromTemplate.forEach((t, i) => { if (i > 0 && !t.isMilestone) t.dependencies = [fromTemplate[i - 1].id]; });
    patch((d) => {
      const spaceId = d.spaces.some((x) => x.id === full.spaceId) ? full.spaceId : d.spaces[0]?.id ?? defaultSpace.id;
      return { spaces: d.spaces.length ? d.spaces : [defaultSpace], projects: [...d.projects, { ...full, spaceId }], tasks: [...fromTemplate, ...d.tasks], activities: log(d, `membuat proyek "${full.name}"`, undefined, full.id) };
    });
    notify('Proyek dibuat', `"${full.name}" siap dikerjakan.`, 'success');
    return full;
  };

  const updateProject: Ctx['updateProject'] = (id, p) => patch((d) => ({ projects: d.projects.map((x) => (x.id === id ? { ...x, ...p } : x)) }));

  const deleteProject: Ctx['deleteProject'] = (id) => {
    if (!requirePerm('proyek.delete')) return false;
    const project = data.projects.find((p) => p.id === id);
    if (!project) return false;
    // Timer yang sedang berjalan di proyek ini dihentikan dulu agar jam kerjanya tetap tercatat.
    if (timer && data.tasks.some((t) => t.id === timer.taskId && t.projectId === id)) stopTimer();
    patch((d) => {
      const gone = new Set(d.tasks.filter((t) => t.projectId === id).map((t) => t.id));
      const onGoneTask = (x: { taskId?: string }) => !!x.taskId && gone.has(x.taskId);
      return {
        projects: d.projects.filter((p) => p.id !== id),
        sprints: d.sprints.filter((s) => s.projectId !== id),
        components: d.components.filter((c) => c.projectId !== id),
        versions: d.versions.filter((v) => v.projectId !== id),
        savedFilters: d.savedFilters.filter((f) => f.projectId !== id),
        tasks: d.tasks.filter((t) => !gone.has(t.id)).map((t) => (t.dependencies.some((x) => gone.has(x)) ? { ...t, dependencies: t.dependencies.filter((x) => !gone.has(x)) } : t)),
        comments: d.comments.filter((c) => !onGoneTask(c)),
        notifications: d.notifications.filter((n) => !onGoneTask(n)),
        activities: log({ ...d, activities: d.activities.filter((a) => a.projectId !== id && !onGoneTask(a)) }, `menghapus proyek "${project.name}"`),
      };
    });
    notify('Proyek dihapus', `"${project.name}" beserta tugasnya sudah dihapus.`, 'success');
    return true;
  };

  const createSpace: Ctx['createSpace'] = (name) => {
    if (!requirePerm('proyek.manage', 'Peran Anda tidak dapat membuat space proyek.')) return '';
    const id = uid('sp');
    patch((d) => ({ spaces: [...d.spaces, { id, name, description: '' }] }));
    notify('Space ditambahkan', name, 'success');
    return id;
  };
  const updateSpace: Ctx['updateSpace'] = (id, p) => {
    if (!requirePerm('proyek.manage')) return;
    patch((d) => ({ spaces: d.spaces.map((s) => (s.id === id ? { ...s, ...p } : s)) }));
    notify('Space diperbarui', undefined, 'success');
  };
  const deleteSpace: Ctx['deleteSpace'] = (id) => {
    if (!requirePerm('proyek.delete', 'Peran Anda tidak dapat menghapus space proyek.')) return;
    patch((d) => ({
      spaces: d.spaces.filter((s) => s.id !== id),
      projects: d.projects.map((p) => (p.spaceId === id ? { ...p, spaceId: '' } : p)),
    }));
    notify('Space dihapus', 'Proyeknya tetap ada di grup Lainnya.');
  };

  // ---------- Sprint & Backlog ----------
  const createSprint: Ctx['createSprint'] = (s) => {
    if (!canManageProject(s.projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat membuat sprint.');
      return null;
    }
    const status = s.status ?? 'planned';
    if (status === 'active' && data.sprints.some((x) => x.projectId === s.projectId && x.status === 'active')) {
      notify('Sprint aktif sudah ada', 'Selesaikan sprint aktif sebelum memulai sprint lain.');
      return null;
    }
    const full: Sprint = { id: uid('sp'), createdBy: me.id, ...s, status };
    patch((d) => ({ sprints: [...d.sprints, full], activities: log(d, `membuat sprint "${full.name}"`, undefined, full.projectId) }));
    notify('Sprint dibuat', full.name, 'success');
    return full;
  };

  const updateSprint: Ctx['updateSprint'] = (id, p) => {
    const cur = data.sprints.find((s) => s.id === id);
    if (!cur) return;
    const projectId = p.projectId ?? cur.projectId;
    if (!canManageProject(cur.projectId) || !canManageProject(projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat mengubah sprint.');
      return;
    }
    if (p.status === 'active' && data.sprints.some((s) => s.id !== id && s.projectId === projectId && s.status === 'active')) {
      notify('Sprint aktif sudah ada', 'Selesaikan sprint aktif sebelum memulai sprint lain.');
      return;
    }
    const next = { ...cur, ...p, createdBy: cur.createdBy };
    const completing = next.status === 'completed' && cur.status !== 'completed';
    patch((d) => ({
      sprints: d.sprints.map((s) => (s.id === id ? next : s)),
      // Selesaikan sprint: tugas belum selesai kembali ke Backlog; tugas rampung tetap menyimpan sprint untuk riwayat.
      ...(completing ? {
        tasks: d.tasks.map((t) => (t.sprintId === id && t.status !== 'done' ? { ...t, sprintId: '', updatedAt: new Date().toISOString() } : t)),
      } : {}),
      activities: log(d, `memperbarui sprint "${next.name}"`, undefined, next.projectId),
    }));
  };

  const deleteSprint: Ctx['deleteSprint'] = (id) => {
    const cur = data.sprints.find((s) => s.id === id);
    if (!cur) return;
    if (!canManageProject(cur.projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat menghapus sprint.');
      return;
    }
    const nowIso = new Date().toISOString();
    patch((d) => ({
      sprints: d.sprints.filter((s) => s.id !== id),
      tasks: d.tasks.map((t) => (t.sprintId === id ? { ...t, sprintId: '', updatedAt: nowIso } : t)),
      activities: log(d, `menghapus sprint "${cur.name}"`, undefined, cur.projectId),
    }));
    notify('Sprint dihapus', cur.name);
  };

  const startSprint: Ctx['startSprint'] = (id) => {
    const cur = data.sprints.find((s) => s.id === id);
    if (!cur) return false;
    if (!canManageProject(cur.projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat memulai sprint.');
      return false;
    }
    if (cur.status === 'active') return true;
    if (data.sprints.some((s) => s.id !== id && s.projectId === cur.projectId && s.status === 'active')) {
      notify('Sprint aktif sudah ada', 'Selesaikan sprint aktif sebelum memulai sprint lain.');
      return false;
    }
    updateSprint(id, { status: 'active' });
    notify('Sprint dimulai', cur.name, 'success');
    return true;
  };

  const completeSprint: Ctx['completeSprint'] = (id) => {
    const cur = data.sprints.find((s) => s.id === id);
    if (!cur) return;
    if (!canManageProject(cur.projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat menyelesaikan sprint.');
      return;
    }
    const sprintTasks = cur.status !== 'completed' ? data.tasks.filter((t) => t.sprintId === id) : [];
    updateSprint(id, { status: 'completed' });
    notify('Sprint diselesaikan', `Tugas belum selesai di "${cur.name}" dikembalikan ke Backlog.`, 'success');
    for (const t of sprintTasks) {
      rulesFor(t, 'sprint_completed').forEach((r) => { void runAutomation(r, t, t.status); });
    }
  };

  // ---------- Komponen & versi rilis ----------
  const createComponent: Ctx['createComponent'] = (c) => {
    if (!canManageProject(c.projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat membuat komponen.');
      return null;
    }
    const name = c.name.trim();
    if (!name) {
      notify('Nama komponen wajib diisi');
      return null;
    }
    const full: Component = { ...c, id: uid('cmp'), name, description: c.description ?? '', leadId: c.leadId || '' };
    patch((d) => ({ components: [...d.components, full] }));
    notify('Komponen dibuat', full.name, 'success');
    return full;
  };

  const updateComponent: Ctx['updateComponent'] = (id, p) => {
    const cur = data.components.find((c) => c.id === id);
    if (!cur) return;
    const projectId = p.projectId ?? cur.projectId;
    if (!canManageProject(cur.projectId) || !canManageProject(projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat mengubah komponen.');
      return;
    }
    const name = p.name !== undefined ? p.name.trim() : cur.name;
    if (!name) {
      notify('Nama komponen wajib diisi');
      return;
    }
    patch((d) => ({
      components: d.components.map((c) => (c.id === id ? {
        ...c, ...p, name,
        ...(p.leadId !== undefined ? { leadId: p.leadId || '' } : {}),
      } : c)),
    }));
  };

  const deleteComponent: Ctx['deleteComponent'] = (id) => {
    const cur = data.components.find((c) => c.id === id);
    if (!cur) return;
    if (!canManageProject(cur.projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat menghapus komponen.');
      return;
    }
    const nowIso = new Date().toISOString();
    patch((d) => ({
      components: d.components.filter((c) => c.id !== id),
      tasks: d.tasks.map((t) => (t.componentId === id ? { ...t, componentId: '', updatedAt: nowIso } : t)),
    }));
    notify('Komponen dihapus', cur.name);
  };

  const versionProblem = (v: Pick<ProjectVersion, 'name' | 'startDate' | 'releaseDate'>): string => {
    if (!v.name.trim()) return 'Nama versi rilis wajib diisi.';
    if (v.startDate && !/^\d{4}-\d{2}-\d{2}$/.test(v.startDate)) return 'Tanggal mulai versi tidak valid.';
    if (v.releaseDate && !/^\d{4}-\d{2}-\d{2}$/.test(v.releaseDate)) return 'Tanggal rilis versi tidak valid.';
    if (v.startDate && v.releaseDate && v.startDate > v.releaseDate) return 'Tanggal mulai versi melebihi tanggal rilis.';
    return '';
  };

  const createVersion: Ctx['createVersion'] = (v) => {
    if (!canManageProject(v.projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat membuat versi rilis.');
      return null;
    }
    const problem = versionProblem(v);
    if (problem) {
      notify('Versi rilis tidak valid', problem);
      return null;
    }
    const full: ProjectVersion = {
      ...v, id: uid('ver'), name: v.name.trim(), description: v.description ?? '',
      status: v.status ?? 'unreleased', startDate: v.startDate ?? '', releaseDate: v.releaseDate ?? '',
    };
    patch((d) => ({ versions: [...d.versions, full] }));
    notify('Versi rilis dibuat', full.name, 'success');
    return full;
  };

  const updateVersion: Ctx['updateVersion'] = (id, p) => {
    const cur = data.versions.find((v) => v.id === id);
    if (!cur) return;
    const projectId = p.projectId ?? cur.projectId;
    if (!canManageProject(cur.projectId) || !canManageProject(projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat mengubah versi rilis.');
      return;
    }
    const next = { ...cur, ...p, name: p.name !== undefined ? p.name.trim() : cur.name };
    const problem = versionProblem(next);
    if (problem) {
      notify('Versi rilis tidak valid', problem);
      return;
    }
    patch((d) => ({ versions: d.versions.map((v) => (v.id === id ? next : v)) }));
  };

  const deleteVersion: Ctx['deleteVersion'] = (id) => {
    const cur = data.versions.find((v) => v.id === id);
    if (!cur) return;
    if (!canManageProject(cur.projectId)) {
      notify('Akses ditolak', 'Hanya Manajer proyek yang dapat menghapus versi rilis.');
      return;
    }
    const nowIso = new Date().toISOString();
    patch((d) => ({
      versions: d.versions.filter((v) => v.id !== id),
      tasks: d.tasks.map((t) => (t.fixVersionId === id ? { ...t, fixVersionId: '', updatedAt: nowIso } : t)),
    }));
    notify('Versi rilis dihapus', cur.name);
  };

  // ---------- Filter tersimpan ----------
  const canTouchSavedFilter = (f: SavedFilter): boolean => {
    if (!canWorkProject(f.projectId)) return false;
    if (f.isShared) return true;
    return f.createdBy === me.id || canManageProject(f.projectId);
  };

  const createSavedFilter: Ctx['createSavedFilter'] = (f) => {
    if (!canWorkProject(f.projectId)) {
      notify('Akses ditolak', 'Anda hanya dapat membaca di proyek ini.');
      return null;
    }
    const name = f.name.trim();
    if (!name) {
      notify('Nama filter wajib diisi');
      return null;
    }
    const full: SavedFilter = {
      ...f, id: uid('sf'), name, createdBy: me.id, isShared: !!f.isShared,
      viewType: f.viewType ?? 'board',
      ...(f.swimlane ? { swimlane: f.swimlane } : {}),
    };
    patch((d) => ({ savedFilters: [...d.savedFilters, full] }));
    notify('Filter disimpan', full.name, 'success');
    return full;
  };

  const updateSavedFilter: Ctx['updateSavedFilter'] = (id, p) => {
    const cur = data.savedFilters.find((f) => f.id === id);
    if (!cur) return;
    if (!canTouchSavedFilter(cur)) {
      notify('Akses ditolak', 'Filter pribadi hanya dapat diubah pembuat atau Manajer proyek.');
      return;
    }
    const name = p.name !== undefined ? p.name.trim() : cur.name;
    if (!name) {
      notify('Nama filter wajib diisi');
      return;
    }
    if (p.projectId && p.projectId !== cur.projectId && !canWorkProject(p.projectId)) {
      notify('Akses ditolak', 'Anda hanya dapat membaca di proyek tujuan.');
      return;
    }
    const next: SavedFilter = {
      ...cur, ...p, name, createdBy: cur.createdBy,
      viewType: p.viewType ?? cur.viewType ?? 'board',
    };
    if (p.swimlane === undefined) next.swimlane = cur.swimlane;
    else if (p.swimlane === null) next.swimlane = null;
    patch((d) => ({ savedFilters: d.savedFilters.map((f) => (f.id === id ? next : f)) }));
  };

  const deleteSavedFilter: Ctx['deleteSavedFilter'] = (id) => {
    const cur = data.savedFilters.find((f) => f.id === id);
    if (!cur) return;
    if (!canTouchSavedFilter(cur)) {
      notify('Akses ditolak', 'Filter pribadi hanya dapat dihapus pembuat atau Manajer proyek.');
      return;
    }
    patch((d) => ({ savedFilters: d.savedFilters.filter((f) => f.id !== id) }));
    notify('Filter dihapus', cur.name);
  };

  // ---------- Timer ----------
  const timerSeconds = timer ? Math.max(0, Math.floor((now - timer.startedAt) / 1000)) : 0;

  /** Total jam di tugas selalu mengikuti catatan waktunya. */
  const shiftLogged = (tasks: Task[], taskId: string | undefined, delta: number) =>
    taskId && delta ? tasks.map((t) => (t.id === taskId ? { ...t, loggedSeconds: Math.max(0, t.loggedSeconds + delta) } : t)) : tasks;

  const addTimeEntry: Ctx['addTimeEntry'] = (e) => {
    if (!requirePerm('waktu.manage')) return;
    patch((d) => ({ timeEntries: [{ ...e, id: uid('te') }, ...d.timeEntries], tasks: shiftLogged(d.tasks, e.taskId, e.durationSeconds) }));
    notify('Waktu dicatat', e.taskTitle, 'success');
  };

  /** Catatan waktu hanya boleh diubah pemiliknya atau pemilik/admin (sama dengan aturan server). */
  const canEditTime: Ctx['canEditTime'] = (e) => can('waktu.manage') && (e.userId === me.id || can('waktu.view_all'));

  const updateTimeEntry: Ctx['updateTimeEntry'] = (id, p) => {
    const cur = data.timeEntries.find((e) => e.id === id);
    if (!cur || !canEditTime(cur)) return;
    const next = { ...cur, ...p };
    patch((d) => ({
      timeEntries: d.timeEntries.map((e) => (e.id === id ? next : e)),
      tasks: shiftLogged(shiftLogged(d.tasks, cur.taskId, -cur.durationSeconds), next.taskId, next.durationSeconds),
    }));
    notify('Catatan waktu diperbarui', next.taskTitle, 'success');
  };

  const deleteTimeEntry: Ctx['deleteTimeEntry'] = (id) => {
    const cur = data.timeEntries.find((e) => e.id === id);
    if (!cur || !canEditTime(cur)) return;
    patch((d) => ({ timeEntries: d.timeEntries.filter((e) => e.id !== id), tasks: shiftLogged(d.tasks, cur.taskId, -cur.durationSeconds) }));
    notify('Catatan waktu dihapus', cur.taskTitle);
  };

  const stopTimer = () => {
    if (!timer) return;
    const secs = Math.floor((Date.now() - timer.startedAt) / 1000);
    const t = data.tasks.find((x) => x.id === timer.taskId);
    changeTimer(null);
    if (secs >= 5 && t) {
      patch((d) => ({
        timeEntries: [{ id: uid('te'), taskId: t.id, taskTitle: t.title, projectId: t.projectId, userId: me.id, date: todayISO(), durationSeconds: secs, isBillable: true }, ...d.timeEntries],
        tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, loggedSeconds: x.loggedSeconds + secs } : x)),
      }));
      if (secs > 12 * 3600) notify('Timer berjalan lebih dari 12 jam', `${fmtClock(secs)} dicatat. Periksa dan betulkan di Time Tracking bila timer lupa dihentikan.`);
      else notify('Timer disimpan', `${fmtClock(secs)} dicatat ke timesheet.`, 'success');
    } else {
      notify('Timer dihentikan', 'Kurang dari 5 detik, tidak dicatat.');
    }
  };

  const startTimer = (taskId: string) => {
    if (!requirePerm('waktu.manage')) return;
    if (timer) stopTimer();
    changeTimer({ taskId, startedAt: Date.now() });
    const t = data.tasks.find((x) => x.id === taskId);
    notify('Timer berjalan', t?.title);
  };

  // ---------- Modul ----------
  const toggleModule: Ctx['toggleModule'] = (k) => {
    if (!requirePerm('modul.manage', 'Peran Anda tidak dapat mengubah modul.')) return false;
    if (!canUseModule(k)) {
      notify('Perlu paket lebih tinggi', k === 'integrations' || k === 'aiAssistant' ? 'Modul ini tersedia di paket Bisnis.' : 'Modul bisnis tersedia mulai paket Pro.');
      setModal('pricing');
      return false;
    }
    const on = !data.workspace.enabledModules[k];
    if (on && data.workspace.plan === 'pro') {
      const active = Object.entries(data.workspace.enabledModules).filter(([key, v]) => v && key !== k).length;
      if (active >= 1) {
        notify('Paket Pro: 1 modul bisnis', 'Matikan modul lain atau upgrade ke Bisnis.');
        setModal('pricing');
        return false;
      }
    }
    patch((d) => ({ workspace: { ...d.workspace, enabledModules: { ...d.workspace.enabledModules, [k]: on } } }));
    notify(on ? 'Modul diaktifkan' : 'Modul dimatikan', undefined, 'success');
    return true;
  };


  const updateWorkspace: Ctx['updateWorkspace'] = (p) => {
    if (!can('pengaturan.manage') && !can('waktu.manage_rates') && !can('modul.manage')) {
      notify('Akses ditolak', 'Peran Anda tidak dapat mengubah pengaturan workspace.');
      return;
    }
    patch((d) => ({ workspace: { ...d.workspace, ...p } }));
  };

  // ---------- CRM ----------
  const addClient: Ctx['addClient'] = (c) => {
    if (!requirePerm('crm.manage')) return null;
    const full: Client = { ...c, id: uid('cl') };
    patch((d) => ({ clients: [...d.clients, full] }));
    notify('Klien ditambahkan', full.company, 'success');
    return full;
  };

  const updateClient: Ctx['updateClient'] = (id, p) => {
    if (!requirePerm('crm.manage')) return;
    patch((d) => ({ clients: d.clients.map((c) => (c.id === id ? { ...c, ...p } : c)) }));
    notify('Klien diperbarui', undefined, 'success');
  };

  const deleteClient: Ctx['deleteClient'] = (id) => {
    if (!requirePerm('crm.manage')) return false;
    const n = data.invoices.filter((i) => i.clientId === id).length;
    if (n) {
      notify('Klien tidak bisa dihapus', `Klien ini punya ${n} invoice yang harus tetap tersimpan. Ubah statusnya menjadi "Klien lama".`);
      return false;
    }
    patch((d) => ({
      clients: d.clients.filter((c) => c.id !== id),
      deals: d.deals.filter((x) => x.clientId !== id),
      projects: d.projects.map((p) => (p.clientId === id ? { ...p, clientId: undefined, clientPortalEnabled: false } : p)),
    }));
    notify('Klien dihapus', undefined, 'info');
    return true;
  };

  const createDeal: Ctx['createDeal'] = (deal, newClient) => {
    if (!requirePerm('crm.manage')) return;
    const clientId = newClient ? uid('cl') : deal.clientId;
    patch((d) => ({
      clients: newClient ? [...d.clients, { ...newClient, id: clientId }] : d.clients,
      deals: [...d.deals, { ...deal, clientId, id: uid('d'), createdAt: new Date().toISOString() }],
    }));
    notify('Deal ditambahkan', deal.need, 'success');
  };

  const moveDeal: Ctx['moveDeal'] = (id, stage) => {
    if (!requirePerm('crm.manage')) return;
    patch((d) => ({ deals: d.deals.map((x) => (x.id === id ? { ...x, stage, closedAt: stage === 'won' || stage === 'lost' ? new Date().toISOString() : undefined, nextAction: stage === 'won' ? 'Proyek berjalan' : x.nextAction } : x)) }));
    if (stage === 'won') {
      confetti({ particleCount: 80, spread: 70 });
      notify('Deal menang!', undefined, 'success');
    }
  };

  const updateDeal: Ctx['updateDeal'] = (id, p) => {
    if (!requirePerm('crm.manage')) return;
    patch((d) => ({ deals: d.deals.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
    notify('Deal diperbarui', undefined, 'success');
  };

  const deleteDeal: Ctx['deleteDeal'] = (id) => {
    if (!requirePerm('crm.manage')) return;
    patch((d) => ({ deals: d.deals.filter((x) => x.id !== id) }));
    notify('Deal dihapus', undefined, 'info');
  };

  // ---------- Keuangan ----------
  const billTo = (clientId: string) => {
    const c = data.clients.find((x) => x.id === clientId);
    return c ? { company: c.company, contact: c.contact } : undefined;
  };

  const numberTaken = (number: string, exceptId?: string) => data.invoices.some((x) => x.id !== exceptId && x.number.toLowerCase() === number.trim().toLowerCase());

  const createInvoice: Ctx['createInvoice'] = (i) => {
    if (!requirePerm('keuangan.manage')) return null;
    if (numberTaken(i.number)) {
      notify('Nomor invoice sudah dipakai', i.number);
      return null;
    }
    const full: Invoice = { ...i, id: uid('inv'), status: 'unpaid', billTo: billTo(i.clientId) };
    patch((d) => ({ invoices: [full, ...d.invoices] }));
    notify('Invoice dibuat', full.number, 'success');
    return full;
  };

  const updateInvoice: Ctx['updateInvoice'] = (id, p) => {
    if (!requirePerm('keuangan.manage')) return false;
    const cur = data.invoices.find((x) => x.id === id);
    if (!cur || cur.status !== 'unpaid') {
      notify('Invoice tidak bisa diubah', 'Hanya invoice yang belum dibayar yang bisa diubah.');
      return false;
    }
    if (p.number && numberTaken(p.number, id)) {
      notify('Nomor invoice sudah dipakai', p.number);
      return false;
    }
    patch((d) => ({ invoices: d.invoices.map((x) => (x.id === id ? { ...x, ...p, ...(p.clientId ? { billTo: billTo(p.clientId) ?? x.billTo } : {}) } : x)) }));
    notify('Invoice diperbarui', p.number ?? cur.number, 'success');
    return true;
  };

  /** Batalkan (arsip tetap ada), aktifkan lagi, atau koreksi salah tandai lunas. */
  const setInvoiceStatus: Ctx['setInvoiceStatus'] = (id, status) => {
    if (!requirePerm('keuangan.manage')) return;
    const cur = data.invoices.find((x) => x.id === id);
    if (!cur || cur.status === status) return;
    patch((d) => ({
      invoices: d.invoices.map((x) => (x.id === id ? { ...x, status, voidAt: status === 'void' ? new Date().toISOString() : undefined, paidAt: undefined, paymentMethod: undefined } : x)),
    }));
    notify(status === 'void' ? 'Invoice dibatalkan' : 'Invoice dikembalikan ke belum dibayar', cur.number);
  };

  const markInvoicePaid: Ctx['markInvoicePaid'] = (id) => {
    if (!can('keuangan.mark_paid') || !requirePerm('keuangan.manage')) {
      if (!can('keuangan.mark_paid')) notify('Akses ditolak', 'Peran Anda tidak dapat menandai invoice lunas.');
      return;
    }
    const inv = data.invoices.find((x) => x.id === id);
    if (!inv || inv.status !== 'unpaid') return;
    patch((d) => ({ invoices: d.invoices.map((x) => (x.id === id ? { ...x, status: 'paid', paidAt: new Date().toISOString(), paymentMethod: 'manual' } : x)) }));
    notify('Invoice ditandai lunas', `${inv.number} dikonfirmasi manual.`, 'success');
  };

  const addExpense: Ctx['addExpense'] = (e) => {
    if (!requirePerm('keuangan.manage')) return;
    patch((d) => ({
      expenses: [{ ...e, id: uid('ex') }, ...d.expenses],
      projects: d.projects.map((p) => (p.id === e.projectId ? { ...p, spent: p.spent + e.amount } : p)),
    }));
    notify('Pengeluaran dicatat', undefined, 'success');
  };

  /** Anggaran terpakai proyek mengikuti pengeluarannya. */
  const shiftSpent = (projects: Project[], projectId: string, delta: number) =>
    delta ? projects.map((p) => (p.id === projectId ? { ...p, spent: Math.max(0, p.spent + delta) } : p)) : projects;

  const updateExpense: Ctx['updateExpense'] = (id, p) => {
    if (!requirePerm('keuangan.manage')) return;
    const cur = data.expenses.find((x) => x.id === id);
    if (!cur) return;
    const next = { ...cur, ...p };
    patch((d) => ({
      expenses: d.expenses.map((x) => (x.id === id ? next : x)),
      projects: shiftSpent(shiftSpent(d.projects, cur.projectId, -cur.amount), next.projectId, next.amount),
    }));
    notify('Pengeluaran diperbarui', next.title, 'success');
  };

  const deleteExpense: Ctx['deleteExpense'] = (id) => {
    if (!requirePerm('keuangan.manage')) return;
    const cur = data.expenses.find((x) => x.id === id);
    if (!cur) return;
    patch((d) => ({ expenses: d.expenses.filter((x) => x.id !== id), projects: shiftSpent(d.projects, cur.projectId, -cur.amount) }));
    notify('Pengeluaran dihapus', cur.title);
  };

  // ---------- SDM ----------
  const checkIn = () => {
    if (!requirePerm('sdm.view')) return;
    if (data.attendances.some((a) => a.userId === me.id && a.date === todayISO())) return notify('Sudah check-in hari ini');
    const hm = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');
    const late = new Date().getHours() * 60 + new Date().getMinutes() > 9 * 60 + 15;
    patch((d) => ({ attendances: [{ id: uid('att'), userId: me.id, date: todayISO(), checkIn: hm, status: late ? 'terlambat' : 'hadir' }, ...d.attendances] }));
    notify('Check-in berhasil', hm, 'success');
  };

  const checkOut = () => {
    if (!requirePerm('sdm.view')) return;
    const hm = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');
    patch((d) => ({ attendances: d.attendances.map((a) => (a.userId === me.id && a.date === todayISO() ? { ...a, checkOut: hm } : a)) }));
    notify('Check-out berhasil', hm, 'success');
  };

  const addLeave: Ctx['addLeave'] = (l) => {
    if (!requirePerm('sdm.view', 'Peran Anda tidak dapat mengajukan cuti.')) return;
    patch((d) => ({ leaves: [{ ...l, id: uid('lv'), userId: me.id, status: 'pending' }, ...d.leaves] }));
    notify('Pengajuan cuti terkirim', undefined, 'success');
  };

  const canCancelLeave: Ctx['canCancelLeave'] = (l) => can('sdm.manage') || (l.userId === me.id && l.status === 'pending');

  const cancelLeave: Ctx['cancelLeave'] = (id) => {
    const l = data.leaves.find((x) => x.id === id);
    if (!l || !canCancelLeave(l)) return;
    patch((d) => ({ leaves: d.leaves.filter((x) => x.id !== id) }));
    notify('Cuti dibatalkan', `${user(l.userId).name} · ${fmtDate(l.startDate)} – ${fmtDate(l.endDate)}`);
  };

  const decideLeave: Ctx['decideLeave'] = (id, ok) => {
    if (!requirePerm('cuti.approve')) return;
    patch((d) => ({ leaves: d.leaves.map((l) => (l.id === id ? { ...l, status: ok ? 'approved' : 'rejected' } : l)) }));
    notify(ok ? 'Cuti disetujui' : 'Cuti ditolak');
  };

  // ---------- Otomasi ----------
  const addAutomation: Ctx['addAutomation'] = (r) => {
    if (!requirePerm('otomasi.manage')) return;
    patch((d) => ({ automations: [...d.automations, { ...r, id: uid('au'), runCount: 0, isActive: true }] }));
    notify('Aturan otomasi disimpan', r.name, 'success');
  };
  const toggleAutomation: Ctx['toggleAutomation'] = (id) => requirePerm('otomasi.manage') && patch((d) => ({ automations: d.automations.map((a) => (a.id === id ? { ...a, isActive: !a.isActive } : a)) }));
  const deleteAutomation: Ctx['deleteAutomation'] = (id) => requirePerm('otomasi.manage') && patch((d) => ({ automations: d.automations.filter((a) => a.id !== id) }));

  // ---------- Notifikasi ----------
  const markAllRead = () => patch((d) => ({ notifications: d.notifications.map((n) => (n.userId === me.id ? { ...n, read: true } : n)) }));
  const markRead = (id: string) => patch((d) => ({ notifications: d.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));

  const value: Ctx = {
    ...data,
    users: data.members, me, account, user, toasts, dismissToast, notify,
    mode, booting, syncStatus,
    loginServer: (email, password) => enterServer(() => api.login(email, password)),
    loginGoogle: (params) => enterServer(() => api.loginGoogle(params)),
    resetPassword: async (email, token, password) => { await enterServer(() => api.reset(email, token, password)); },
    can,
    permissions: [...permissionSet],
    projectRoleOf, canWorkProject, canManageProject, canManageProjectMembers, isProjectViewer,
    registerServer: (name, email, password, invite) => enterServer(() => api.register(name, email, password, invite)),
    updateMember: (id, p) => patch((d) => ({ members: d.members.map((m) => (m.id === id ? { ...m, ...p } : m)) })),
    removeMemberRecord: (id) => patch((d) => ({ members: d.members.filter((m) => m.id !== id) })),
    updateMyPhone: (phone) => {
      const clean = phone.trim();
      if (clean && !/^[0-9+\-\s()]{8,20}$/.test(clean)) { notify('Nomor tidak valid', 'Gunakan angka, mis. 0812 3456 7890.'); return; }
      patch((d) => ({ members: d.members.map((m) => (m.id === meId ? { ...m, phone: clean || undefined } : m)) }));
      notify(clean ? 'Nomor WhatsApp disimpan' : 'Nomor WhatsApp dihapus', undefined, 'success');
    },
    setMyAvatar: async (file) => {
      const image = await prepareAvatar(file);
      const { url } = await api.uploadAvatar(image);
      patch((d) => ({ members: d.members.map((m) => (m.id === meId ? { ...m, avatarUrl: url } : m)) }));
      notify('Foto profil diperbarui', undefined, 'success');
    },
    removeMyAvatar: async () => {
      await api.deleteAvatar();
      patch((d) => ({ members: d.members.map((m) => (m.id === meId ? { ...m, avatarUrl: undefined } : m)) }));
      notify('Foto profil dihapus');
    },
    integrations, refreshIntegrations, refreshNow,
    workspaces, refreshWorkspaces, switchWorkspace,
    createWorkspace: async (name) => {
      try {
        const { workspace } = await api.createWorkspace(name.trim());
        const ok = await switchWorkspace(workspace.id);
        if (ok) notify('Workspace dibuat', `"${workspace.name}" siap dipakai. Undang tim lewat Pengaturan.`, 'success');
        return ok;
      } catch (e) {
        notify('Gagal membuat workspace', errMsg(e));
        return false;
      }
    },
    leaveWorkspace: async () => {
      const cur = accountRef.current;
      if (!cur) return false;
      try {
        const r = await api.leaveWorkspace(cur.workspace_id);
        await openWorkspace(r.defaultWorkspaceId);
        notify('Anda keluar dari workspace', cur.workspace_name);
        return true;
      } catch (e) {
        notify('Gagal keluar', errMsg(e));
        return false;
      }
    },
    acceptInvite: async (token) => {
      const r = await api.acceptInvite(token);
      await openWorkspace(r.workspace_id);
      notify('Selamat bergabung', `Anda kini anggota ${r.user.workspace_name}.`, 'success');
    },
    renameMe: async (name) => {
      const clean = name.trim();
      if (!clean) return;
      if (mode === 'server') { const r = await api.updateMe(clean); setAccount(r.user); }
      const parts = clean.split(/\s+/);
      patch((d) => ({ members: d.members.map((m) => (m.id === meId ? { ...m, name: clean, shortName: parts[0], initials: (parts[0][0] + (parts[1]?.[0] ?? parts[0][1] ?? '')).toUpperCase() } : m)) }));
      notify('Nama diperbarui', undefined, 'success');
    },
    logout: () => {
      if (mode === 'server') {
        api.logout().catch(() => undefined);
        clearToken();
        setActiveWorkspace(null);
        synced.current = null;
        setMode('local');
        setData(initial());
      } else patch(() => ({ loggedIn: false }));
      notify('Anda telah keluar', 'Sampai jumpa lagi!', 'success');
    },
    createTask, taskKey, updateTask, canDeleteTask, deleteTask, moveTask, bulkUpdateTasks, bulkDeleteTasks, toggleSubtask, addSubtask, deleteSubtask, addComment, addAttachment, deleteAttachment, uploadAttachment,
    createProject, updateProject, deleteProject, createSpace, updateSpace, deleteSpace,
    createSprint, updateSprint, deleteSprint, startSprint, completeSprint,
    createComponent, updateComponent, deleteComponent, createVersion, updateVersion, deleteVersion,
    createSavedFilter, updateSavedFilter, deleteSavedFilter,
    timer, timerSeconds, startTimer, stopTimer, addTimeEntry, canEditTime, updateTimeEntry, deleteTimeEntry,
    toggleModule, updateWorkspace, canUseModule,
    addClient, updateClient, deleteClient, createDeal, moveDeal, updateDeal, deleteDeal, createInvoice, updateInvoice, setInvoiceStatus, markInvoicePaid, addExpense, updateExpense, deleteExpense,
    checkIn, checkOut, addLeave, decideLeave, canCancelLeave, cancelLeave,
    addAutomation, toggleAutomation, deleteAutomation, markAllRead, markRead,
    createTaskOpen,
    openCreateTask: (o) => setCreateTaskOpen(o ?? {}),
    closeCreateTask: () => setCreateTaskOpen(null),
    modal, setModal,
  };

  // Semua nilai yang dibaca konsumen lewat konteks harus ada di daftar ini, kalau tidak komponen tidak melihat perubahannya.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const memo = useMemo(() => value, [data, toasts, timer, now, createTaskOpen, modal, account, integrations, syncStatus, mode, booting, workspaces]);
  return <AppCtx.Provider value={memo}>{children}</AppCtx.Provider>;
};
