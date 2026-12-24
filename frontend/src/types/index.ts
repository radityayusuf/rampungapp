// Struktur data: Workspace → Space → Proyek → Task → Subtask

export type Priority = 'low' | 'medium' | 'high';

// Kolom board: Ide → Dikerjakan → Review → Rampung
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';

export type IssueType = 'task' | 'story' | 'bug' | 'epic';
export type SprintStatus = 'planned' | 'active' | 'completed';
export type VersionStatus = 'unreleased' | 'released' | 'archived';
export type Swimlane = 'none' | 'assignee' | 'priority' | 'epic' | 'label';
export type SavedFilterViewType = 'board' | 'list';

export interface User {
  id: string;
  name: string;
  shortName: string;
  initials: string;
  color: string; // warna avatar
  email: string;
  phone?: string;
  /** Jalur foto profil di server, mis. /avatars/u1-….jpg. */
  avatarUrl?: string;
  /** Key peran workspace (bawaan atau kustom, mis. owner/admin/member/finance/viewer). */
  role: string;
  roleName?: string;
  title?: string;
}

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
  assigneeId?: string;
}

export interface Comment {
  id: string;
  taskId: string;
  userId: string;
  content: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  name: string;
  size: string;
  uploadedAt: string;
  url?: string;
}

export interface Task {
  id: string;
  /** Nomor urut tiket per proyek (kunci tiket = AWALAN-nomor). Tugas lama tanpa nomor diurutkan dari waktu pembuatan. */
  num?: number;
  projectId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string;
  watcherIds: string[];
  label: string;
  startDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  isMilestone?: boolean;
  type: IssueType;
  /** Epic induk (id task berjenis epic) di proyek yang sama; kosong bila tidak ada. */
  epicId: string;
  /** Sprint tempat tugas direncanakan/dikerjakan; kosong berarti Backlog. */
  sprintId: string;
  /** Estimasi ukuran tugas (story point); null dipakai lokal untuk mengosongkan nilai. */
  storyPoints?: number | null;
  /** Komponen proyek tempat tugas ini berada; kosong bila tanpa komponen. */
  componentId: string;
  /** Versi rilis proyek yang memperbaiki/menyertakan tugas ini; kosong bila tanpa versi. */
  fixVersionId: string;
  estimatedHours?: number;
  loggedSeconds: number;
  subtasks: Subtask[];
  dependencies: string[]; // id task yang harus selesai dulu
  attachments: Attachment[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export type ProjectRole = 'manager' | 'member' | 'viewer';

export interface ProjectMember {
  userId: string;
  role: ProjectRole;
}

export interface Project {
  id: string;
  spaceId: string;
  name: string;
  shortName: string;
  /** Awalan kunci tiket yang dibekukan (mis. DA22). Kosong = dihitung dari nama proyek. */
  key?: string;
  description: string;
  clientId?: string;
  budget: number; // Rupiah
  spent: number; // Rupiah
  startDate: string;
  dueDate: string;
  status: 'active' | 'completed' | 'on_hold';
  docsContent: string;
  memberIds: string[];
  /** Pembuat/pemilik proyek; selalu Manajer. */
  ownerId?: string;
  /** Keanggotaan proyek beserta perannya (dari server). */
  members?: ProjectMember[];
  /** Peran efektif pengguna saat ini pada proyek ini (null = bukan anggota proyek). */
  myRole?: ProjectRole | null;
  clientPortalEnabled: boolean;
  portalToken?: string;
  /** Fitur opsional per proyek: Epic dan Sprint/Backlog. */
  enableEpics: boolean;
  enableSprints: boolean;
  boardSwimlane: Swimlane;
  /** Batas WIP per status board (kosong = tanpa batas). */
  wipLimits: Partial<Record<TaskStatus, number>>;
}

export interface Sprint {
  id: string;
  projectId: string;
  name: string;
  goal: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: SprintStatus;
  createdBy?: string;
}

export interface Component {
  id: string;
  projectId: string;
  name: string;
  description: string;
  leadId?: string;
}

export interface ProjectVersion {
  id: string;
  projectId: string;
  name: string;
  description: string;
  status: VersionStatus;
  startDate: string; // YYYY-MM-DD
  releaseDate: string; // YYYY-MM-DD
}

/** Filter papan/daftar proyek yang dapat disimpan bersama. */
export interface ProjectFilterQuery {
  q?: string;
  who?: string;
  prio?: string;
  type?: string;
  status?: string;
  epicId?: string;
  componentId?: string;
  fixVersionId?: string;
  hasPoints?: boolean;
  onlyMine?: boolean;
  onlyHigh?: boolean;
  onlyDueSoon?: boolean;
  onlyAttach?: boolean;
  sprintScope?: 'all' | 'active';
}

export interface SavedFilter {
  id: string;
  projectId: string;
  name: string;
  query: ProjectFilterQuery;
  isShared: boolean;
  viewType?: SavedFilterViewType;
  swimlane?: Swimlane | null;
  createdBy: string;
}

export interface Space {
  id: string;
  name: string;
  description: string;
}

export type ModuleKey = 'timeTracking' | 'crm' | 'finance' | 'sdm' | 'integrations' | 'aiAssistant';

export type Plan = 'gratis' | 'pro' | 'bisnis' | 'enterprise';

export interface Workspace {
  id: string;
  name: string;
  plan: Plan;
  /** Diisi server: paket berbayar berlaku sampai (null = Gratis/tanpa batas). */
  planUntil?: string | null;
  enabledModules: Record<ModuleKey, boolean>;
  company?: CompanyProfile;
  whatsappNumber?: string;
  whatsappConnected: boolean;
  hourlyRate: number;
  storageUsedMB: number;
  storageMaxMB: number;
}

export interface TimeEntry {
  id: string;
  taskId?: string;
  taskTitle: string;
  projectId?: string;
  userId: string;
  date: string; // YYYY-MM-DD
  durationSeconds: number;
  isBillable: boolean;
  note?: string;
}

export interface Client {
  id: string;
  company: string;
  contact: string;
  email: string;
  phone: string;
  status: 'lead' | 'active' | 'past';
}

export type DealStage = 'prospect' | 'proposal' | 'negotiation' | 'won' | 'lost';

export interface Deal {
  id: string;
  clientId: string;
  need: string;
  value: number; // Rupiah
  stage: DealStage;
  nextAction: string;
  urgent: boolean;
  createdAt: string;
  closedAt?: string;
}

export interface Expense {
  id: string;
  projectId: string;
  category: 'operasional' | 'vendor' | 'software' | 'transport' | 'lainnya';
  title: string;
  amount: number;
  date: string;
}

export interface InvoiceItem {
  description: string;
  /** Jumlah × harga satuan; invoice lama hanya punya amount. */
  qty?: number;
  price?: number;
  amount: number;
}

/** Identitas penerbit invoice, diisi pemilik/admin di halaman Keuangan. */
export interface CompanyProfile {
  name: string;
  address: string;
  email: string;
  phone: string;
  npwp: string;
  bankName: string;
  bankNumber: string;
  bankHolder: string;
  /** Awalan nomor invoice, mis. INV. */
  prefix: string;
  /** Catatan kaki bawaan. */
  note: string;
}

export interface Invoice {
  id: string;
  number: string;
  clientId: string;
  projectId?: string;
  items: InvoiceItem[];
  issueDate: string;
  dueDate: string;
  status: 'unpaid' | 'paid' | 'void';
  paidAt?: string;
  voidAt?: string;
  /** PPN dalam persen. */
  taxRate?: number;
  note?: string;
  /** Nama klien saat invoice diterbitkan, agar arsip tidak berubah bila data klien diubah. */
  billTo?: { company: string; contact: string };
  /** qris = dibayar lewat Midtrans (diverifikasi server); manual = dikonfirmasi admin. */
  paymentMethod?: 'qris' | 'manual';
  paymentRef?: string;
}

export interface Attendance {
  id: string;
  userId: string;
  date: string;
  checkIn: string;
  checkOut?: string;
  status: 'hadir' | 'terlambat' | 'izin' | 'cuti';
  location?: string;
}

export interface LeaveRequest {
  id: string;
  userId: string;
  /** Jenis & alasan hanya dikirim server untuk cuti milik sendiri, atau ke pemilik/admin. */
  type?: 'tahunan' | 'sakit' | 'khusus';
  startDate: string;
  endDate: string;
  reason?: string;
  status: 'pending' | 'approved' | 'rejected';
}

export type AutomationTrigger =
  | 'status_changed' | 'task_created' | 'due_soon'
  | 'priority_changed' | 'assignee_changed' | 'comment_added' | 'sprint_completed';
export type AutomationAction =
  | 'notify_whatsapp' | 'notify_assignee' | 'set_priority_high' | 'notify_client'
  | 'set_priority' | 'set_status';

export interface AutomationCondition {
  projectId?: string;
  priority?: Priority;
  type?: IssueType;
}

export interface AutomationRule {
  id: string;
  name: string;
  trigger: AutomationTrigger;
  triggerValue?: TaskStatus;
  action: AutomationAction;
  /** Nilai untuk aksi set_status (TaskStatus) atau set_priority (Priority). */
  actionValue?: TaskStatus | Priority;
  condition?: AutomationCondition;
  /** Batasi aturan ke satu proyek (opsional). */
  projectId?: string;
  isActive: boolean;
  runCount: number;
}

export interface Activity {
  id: string;
  userId: string;
  text: string;
  taskId?: string;
  projectId?: string;
  /** Metadata terstruktur untuk perubahan bidang (mis. { field: 'status', from: 'todo', to: 'in_progress' }). */
  meta?: { field?: string; from?: unknown; to?: unknown } & Record<string, unknown>;
  createdAt: string;
}

export interface Notification {
  id: string;
  userId: string; // penerima
  actorId: string;
  kind: 'mention' | 'assign' | 'due' | 'status' | 'comment';
  text: string;
  taskId?: string;
  read: boolean;
  createdAt: string;
}

export type ProjectView = 'kanban' | 'list' | 'kalender' | 'timeline' | 'tabel' | 'docs' | 'backlog';

export type Route =
  | { page: 'landing' }
  | { page: 'login'; mode: 'masuk' | 'daftar' }
  | { page: 'beranda' }
  | { page: 'tugas-saya' }
  | { page: 'inbox' }
  | { page: 'dashboard'; projectId?: string; view?: ProjectView }
  | { page: 'tugas'; taskId: string }
  | { page: 'time' }
  | { page: 'crm'; tab: 'pipeline' | 'klien' | 'portal' }
  | { page: 'keuangan' }
  | { page: 'sdm' }
  | { page: 'pengaturan' }
  | { page: 'anggota'; tab?: 'anggota' | 'peran' }
  | { page: 'otomasi' }
  | { page: 'space' }
  | { page: 'template' }
  | { page: 'integrasi' }
  | { page: 'gabung'; token: string }
  | { page: 'portal'; token: string }
  | { page: 'lupa' }
  | { page: 'admin'; section: AdminSection }
  | { page: 'notfound' }
  | { page: 'reset'; token: string; email: string };

/** Bagian Panel Superadmin (#/admin/:bagian). */
export type AdminSection = 'ringkasan' | 'workspace' | 'pengguna' | 'paket' | 'pembayaran' | 'pengaturan' | 'sistem';
