import type { AutomationAction, AutomationTrigger, DealStage, IssueType, ModuleKey, Plan, Priority, SprintStatus, Swimlane, TaskStatus, VersionStatus } from '../types';

export const STATUS_ORDER: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];

export const ISSUE_TYPE_ORDER: IssueType[] = ['task', 'story', 'bug', 'epic'];

export const ISSUE_TYPE: Record<IssueType, { label: string; fg: string; bg: string }> = {
  task: { label: 'Tugas', fg: '#0B5F54', bg: '#E3F3F0' },
  story: { label: 'Cerita', fg: '#1D5FA8', bg: '#E6EFFA' },
  bug: { label: 'Bug', fg: '#B42318', bg: '#FDECEA' },
  epic: { label: 'Epic', fg: '#5B3AA8', bg: '#F0EBFB' },
};

export const SPRINT_STATUS: Record<SprintStatus, { label: string; fg: string; bg: string }> = {
  planned: { label: 'Direncanakan', fg: '#5B6670', bg: '#ECEEEA' },
  active: { label: 'Aktif', fg: '#0B5F54', bg: '#E3F3F0' },
  completed: { label: 'Selesai', fg: '#1D5FA8', bg: '#E6EFFA' },
};

export const SWIMLANES: { key: Swimlane; label: string }[] = [
  { key: 'none', label: 'Tanpa swimlane' },
  { key: 'assignee', label: 'Penanggung jawab' },
  { key: 'priority', label: 'Prioritas' },
  { key: 'epic', label: 'Epic' },
  { key: 'label', label: 'Label' },
];

export const VERSION_STATUS: Record<VersionStatus, { label: string; fg: string; bg: string }> = {
  unreleased: { label: 'Belum rilis', fg: '#5B6670', bg: '#ECEEEA' },
  released: { label: 'Sudah rilis', fg: '#0B5F54', bg: '#E3F3F0' },
  archived: { label: 'Diarsipkan', fg: '#6B4A00', bg: '#FDF3DC' },
};

export const VERSION_STATUS_ORDER: VersionStatus[] = ['unreleased', 'released', 'archived'];

export const AUTOMATION_TRIGGERS: AutomationTrigger[] = [
  'status_changed', 'task_created', 'due_soon', 'priority_changed', 'assignee_changed', 'comment_added', 'sprint_completed',
];

export const AUTOMATION_TRIGGER_LABEL: Record<AutomationTrigger, string> = {
  status_changed: 'Status berubah',
  task_created: 'Tugas dibuat',
  due_soon: 'Tenggat besok',
  priority_changed: 'Prioritas berubah',
  assignee_changed: 'Penanggung jawab berubah',
  comment_added: 'Komentar ditambahkan',
  sprint_completed: 'Sprint diselesaikan',
};

export const AUTOMATION_ACTIONS: AutomationAction[] = [
  'notify_assignee', 'notify_whatsapp', 'notify_client', 'set_priority_high', 'set_priority', 'set_status',
];

export const AUTOMATION_ACTION_LABEL: Record<AutomationAction, string> = {
  notify_assignee: 'kabari penanggung jawab',
  notify_whatsapp: 'kirim pengingat WhatsApp',
  notify_client: 'kabari klien lewat WhatsApp',
  set_priority_high: 'naikkan prioritas ke Tinggi',
  set_priority: 'atur prioritas',
  set_status: 'atur status',
};

export const automationTriggerText = (t: AutomationTrigger, v?: TaskStatus): string =>
  t === 'status_changed'
    ? `Status berubah${v ? ` ke ${STATUS[v].label}` : ''}`
    : AUTOMATION_TRIGGER_LABEL[t];

export const automationActionText = (a: AutomationAction, v?: string): string => {
  if (a === 'set_priority' && v && v in PRIORITY) return `atur prioritas ke ${PRIORITY[v as Priority].label}`;
  if (a === 'set_status' && v && v in STATUS) return `atur status ke ${STATUS[v as TaskStatus].label}`;
  return AUTOMATION_ACTION_LABEL[a];
};

/** Nama bidang untuk riwayat aktivitas terstruktur. */
export const FIELD_LABEL: Record<string, string> = {
  status: 'Status',
  priority: 'Prioritas',
  assigneeId: 'Penanggung jawab',
  dueDate: 'Tenggat',
  startDate: 'Tanggal mulai',
  type: 'Jenis tiket',
  epicId: 'Epic',
  sprintId: 'Sprint',
  projectId: 'Proyek',
  label: 'Label',
  isMilestone: 'Milestone',
  estimatedHours: 'Estimasi',
  storyPoints: 'Story point',
  componentId: 'Komponen',
  fixVersionId: 'Versi rilis',
  title: 'Judul',
  description: 'Deskripsi',
};
export const fieldLabel = (field: string): string => FIELD_LABEL[field] ?? field;
/** Teks nilai bidang apa adanya; pemanggil dapat memperkaya id menjadi nama. */
export const fieldValueText = (field: string, value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'status') return STATUS[value as TaskStatus]?.label ?? String(value);
  if (field === 'priority') return PRIORITY[value as Priority]?.label ?? String(value);
  if (field === 'type') return ISSUE_TYPE[value as IssueType]?.label ?? String(value);
  if (field === 'isMilestone') return value ? 'Ya' : 'Tidak';
  if (field === 'storyPoints') return value === null || value === undefined || value === '' ? '—' : `${String(value)} SP`;
  return String(value);
};

export const STATUS: Record<TaskStatus, { label: string; dot: string; bg: string; fg: string; bar: string }> = {
  todo: { label: 'Ide', dot: '#9AA39C', bg: '#ECEEEA', fg: '#3D4750', bar: '#9AA39C' },
  in_progress: { label: 'Dikerjakan', dot: '#1D5FA8', bg: '#E6EFFA', fg: '#1D5FA8', bar: '#1D5FA8' },
  review: { label: 'Review', dot: '#F2B33D', bg: '#FDF3DC', fg: '#6B4A00', bar: '#F2B33D' },
  done: { label: 'Rampung', dot: '#0F9D8A', bg: '#E3F3F0', fg: '#0B5F54', bar: '#0F9D8A' },
};

export const PRIORITY: Record<Priority, { label: string; fg: string; bg: string }> = {
  high: { label: 'Tinggi', fg: '#B42318', bg: '#FDECEA' },
  medium: { label: 'Sedang', fg: '#8A5A00', bg: '#FDF3DC' },
  low: { label: 'Rendah', fg: '#5B6670', bg: '#ECEEEA' },
};

export const LABELS: Record<string, [string, string]> = {
  Desain: ['#F0EBFB', '#5B3AA8'],
  Riset: ['#E6EFFA', '#1D5FA8'],
  Marketing: ['#FDF3DC', '#6B4A00'],
  Backend: ['#E3F3F0', '#0B5F54'],
  Konten: ['#FCEBE3', '#9A3F0B'],
  Manajemen: ['#ECEEEA', '#3D4750'],
};

export const labelColors = (label: string): [string, string] => LABELS[label] ?? ['#ECEEEA', '#3D4750'];

export const DEAL_STAGES: { key: DealStage; label: string }[] = [
  { key: 'prospect', label: 'Prospek' },
  { key: 'proposal', label: 'Proposal' },
  { key: 'negotiation', label: 'Negosiasi' },
  { key: 'won', label: 'Menang' },
];

export const TONE = {
  urgent: ['#FDF3DC', '#6B4A00'],
  calm: ['#ECEEEA', '#3D4750'],
  won: ['#E3F3F0', '#0B5F54'],
  late: ['#FDECEA', '#B42318'],
  info: ['#E6EFFA', '#1D5FA8'],
} as const;

export const MODULES: { key: ModuleKey; name: string; desc: string; minPlan: Plan }[] = [
  { key: 'timeTracking', name: 'Time Tracking', desc: 'Timer per task, timesheet, rekap jam kerja.', minPlan: 'pro' },
  { key: 'crm', name: 'CRM Klien', desc: 'Data klien, pipeline deal, portal klien untuk melihat progres.', minPlan: 'pro' },
  { key: 'finance', name: 'Keuangan Proyek', desc: 'Anggaran, pengeluaran, invoice, dan pelunasan.', minPlan: 'pro' },
  { key: 'sdm', name: 'SDM', desc: 'Absensi, cuti, dan kapasitas tim.', minPlan: 'pro' },
  { key: 'integrations', name: 'Integrasi', desc: 'Notifikasi WhatsApp, Google Calendar, Slack, API publik.', minPlan: 'bisnis' },
  { key: 'aiAssistant', name: 'Asisten AI', desc: 'Pecah ide jadi daftar task, ringkasan progres mingguan.', minPlan: 'bisnis' },
];

export const PLANS: { key: Plan; name: string; monthly: number | null; unit: string; desc: string; cta: string; items: string[]; popular?: boolean }[] = [
  { key: 'gratis', name: 'Gratis', monthly: 0, unit: 'sampai 5 anggota', desc: 'Untuk tim kecil yang baru mulai.', cta: 'Mulai gratis', items: ['Board, List, dan Kalender', '3 proyek aktif', 'Komentar dan @mention', 'Penyimpanan 1 GB'] },
  { key: 'pro', name: 'Pro', monthly: 149000, unit: 'per bulan · sampai 10 anggota', desc: 'Untuk tim yang butuh perencanaan lengkap.', cta: 'Coba Pro 14 hari', popular: true, items: ['Proyek tanpa batas', 'Timeline/Gantt dan dependensi', 'Otomasi', '1 modul bisnis pilihan'] },
  { key: 'bisnis', name: 'Bisnis', monthly: 349000, unit: 'per bulan · sampai 30 anggota', desc: 'Untuk agensi dan perusahaan yang melayani klien.', cta: 'Pilih Bisnis', items: ['Semua modul bisnis', 'Portal klien', 'Integrasi WhatsApp & otomasi', 'Invoice dan pelunasan klien'] },
  { key: 'enterprise', name: 'Enterprise', monthly: null, unit: 'harga sesuai kebutuhan', desc: 'Untuk organisasi dengan kebutuhan khusus.', cta: 'Hubungi kami', items: ['Semua fitur Bisnis', 'Harga dan kontrak khusus', 'Bantuan instalasi di server sendiri', 'Pendampingan onboarding tim'] },
];

export const PLAN_RANK: Record<Plan, number> = { gratis: 0, pro: 1, bisnis: 2, enterprise: 3 };
