// Klien API Rampung (Node.js & Laravel). Token disimpan di localStorage.
const BASE: string = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000/api';
const TOKEN_KEY = 'rampung_token';

export class ApiError extends Error {
  status: number;
  /** Kode galat dari server, mis. NO_WORKSPACE (bukan anggota workspace yang diminta). */
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Workspace yang sedang dibuka di tab ini; dikirim di setiap permintaan (header X-Workspace-Id),
 * sehingga dua tab bisa membuka workspace berbeda tanpa tertukar. null = workspace bawaan akun.
 */
let activeWorkspace: number | null = null;
const WS_KEY = 'rampung_workspace';
export const getActiveWorkspace = () => activeWorkspace;
export const setActiveWorkspace = (id: number | null) => {
  activeWorkspace = id;
  for (const store of [sessionStorage, localStorage]) {
    try {
      if (id) store.setItem(WS_KEY, String(id));
      else store.removeItem(WS_KEY);
    } catch { /* abaikan */ }
  }
};
export const storedWorkspace = (): number | null => {
  for (const store of [sessionStorage, localStorage]) {
    try { const v = Number(store.getItem(WS_KEY)); if (Number.isInteger(v) && v > 0) return v; } catch { /* abaikan */ }
  }
  return null;
};
const wsHeader = (): Record<string, string> => (activeWorkspace ? { 'X-Workspace-Id': String(activeWorkspace) } : {});
const lostWorkspace = () => window.dispatchEvent(new CustomEvent('rampung:no-workspace'));

export const getToken = () => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
export const setToken = (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* abaikan */ } };
export const clearToken = () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* abaikan */ } };

async function call<T>(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const token = init.auth === false ? null : getToken();
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: init.method ?? 'GET',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}`, ...wsHeader() } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError('Server tidak terjangkau. Pastikan backend berjalan.', 0);
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 429) throw new ApiError('Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.', 429);
  if (!res.ok) {
    const first = json?.errors ? (Object.values(json.errors)[0] as string[])[0] : undefined;
    if (json?.code === 'NO_WORKSPACE') lostWorkspace();
    throw new ApiError(first ?? json?.message ?? `Permintaan gagal (${res.status}).`, res.status, json?.code);
  }
  return json as T;
}

/** Kirim multipart (unggah berkas) dengan penanganan galat yang sama seperti call(). */
async function callForm<T>(path: string, form: FormData, method = 'POST'): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(BASE + path, { method, headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}`, ...wsHeader() } : {}) }, body: form });
  } catch {
    throw new ApiError('Server tidak terjangkau. Pastikan backend berjalan.', 0);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (json?.code === 'NO_WORKSPACE') lostWorkspace();
    throw new ApiError(json?.message ?? `Permintaan gagal (${res.status}).`, res.status, json?.code);
  }
  return json as T;
}

/** Ambil berkas yang butuh login (bukti transfer, laporan) sebagai Blob. */
async function fetchBlob(path: string): Promise<Blob> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(BASE + path, { headers: token ? { Authorization: `Bearer ${token}`, ...wsHeader() } : {} });
  } catch {
    throw new ApiError('Server tidak terjangkau. Pastikan backend berjalan.', 0);
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new ApiError(j?.message ?? `Permintaan gagal (${res.status}).`, res.status);
  }
  return res.blob();
}

/** Simpan Blob sebagai unduhan, atau buka di tab baru bila `open`. */
export function saveBlob(blob: Blob, filename: string, open = false) {
  const url = URL.createObjectURL(blob);
  if (open) {
    window.open(url, '_blank', 'noopener');
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export type Role = string;
export interface ApiUser { id: number; name: string; email: string; role: Role; role_name?: string; permissions?: string[]; workspace_id: number; workspace_name: string; is_superadmin?: boolean }
export interface ApiWorkspace { id: number; name: string; role: Role; role_name?: string; plan: 'gratis' | 'pro' | 'bisnis' | 'enterprise'; members: number; current: boolean; isDefault: boolean }
export interface Change { c: string; id: string; data: unknown | null }
export interface PullResult { empty: boolean; rev: number; role?: Role; roleName?: string; permissions?: string[]; collections: Record<string, unknown[]> }
export interface ApiMember { id: number; name: string; email: string; role: Role; role_name?: string; role_id?: number | null; is_owner?: boolean }
export interface ApiInvite { id: number; email: string; role: Role; role_name?: string; role_id?: number | null; project_id?: string | null; project_name?: string | null; project_role?: string | null; project_role_name?: string | null; token: string; created_at: string }
export interface ApiPermission { code: string; page: string; pageLabel: string; category: 'view' | 'manage' | 'extra'; label: string; description: string }
export interface ApiRole {
  id: number; key: string; name: string; description: string; is_owner: boolean; is_system: boolean;
  position: number; permissions: string[]; member_count: number;
}
export interface ApiRoleCatalog {
  pages: { key: string; label: string }[];
  permissions: ApiPermission[];
  defaults: { key: string; name: string; description: string; is_owner: boolean; permissions: string[] }[];
}
export interface ApiAuditEvent {
  id: number; actor_id: number | null; actor_name: string; action: string; target_type: string | null;
  target_id: string | null; meta: Record<string, unknown> | null; ip: string | null; created_at: string | null;
}
export interface ApiPlatformAdmin {
  user_id: number; name: string; email: string; active: boolean; granted_at: string;
  granted_by: { id: number; name: string; email: string } | null; revoked_at: string | null; note: string;
}
export interface ApiEmployee { id: string; userId: string | null; name: string; position: string; department: string; joinDate: string; status: 'active' | 'inactive'; createdAt: string }
export interface ApiBudget { id: string; projectId: string | null; amount: number; periodStart: string; periodEnd: string; createdAt: string | null }
export interface ApiTemplateTask { title: string; label: string; priority: string; startDay: number; endDay: number; subtasks: string[]; milestone: boolean }
export interface ApiProjectTemplate { id: string; name: string; tasks: ApiTemplateTask[]; createdAt: string | null; updatedAt: string | null }
export interface ApiWebhook { id: string; url: string; secret: string; isActive: boolean; createdAt: string | null }
export interface ApiWebhookDelivery { id: string; responseStatus: number | null; sentAt: string; payload: unknown }
export interface ApiIntegrationLog { id: string; provider: string; status: string; message: string; createdAt: string | null }
export interface ApiInvoiceReminder { id: string; sentAt: string; channel: string }
export interface ApiPlanHistoryEntry { id: string; planCode: string; planName: string; changedBy: string | null; oldValue: unknown; newValue: unknown; createdAt: string | null }
export interface ApiProjectView { id: string; type: string; config: Record<string, unknown> | null; position: number; updatedAt: string | null }
export interface ApiToken { id: number; name: string; created_at: string; last_used_at: string | null }
export interface PortalData {
  workspace: string; client: string | null;
  project: { name: string; description: string; startDate: string | null; dueDate: string | null };
  tasks: { title: string; status: string; dueDate: string | null; assignee: string | null; subtasks: number; subtasksDone: number }[];
}

export interface UploadResult {
  id: number;
  name: string;
  storedName: string;
  size: number;
  mimeType: string;
  url: string;
  uploadedAt: string;
}

export type PaymentStatus = 'pending' | 'submitted' | 'paid' | 'rejected' | 'expired';
export interface PlanPurchaseMeta {
  plan: 'pro' | 'bisnis'; period: 'monthly' | 'yearly'; seats: number; months: number; pricePerMonth?: number; flat?: boolean; memberLimit?: number | null; pricePerUserMonth?: number;
  transfer?: { method?: 'qris' | 'bank'; senderName?: string; note?: string };
}
/** Satu tagihan paket. Nominal = harga paket + kode unik; semuanya dihitung server. */
export interface PlanPayment {
  orderId: string;
  status: PaymentStatus;
  amount: number;
  baseAmount: number;
  uniqueCode: number;
  expiresAt: string | null;
  createdAt: string | null;
  submittedAt: string | null;
  paidAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  hasProof: boolean;
  proofName: string | null;
  meta: PlanPurchaseMeta;
}
export interface BankAccount { id: string; bank: string; number: string; holder: string }
/** Tujuan pembayaran yang diatur superadmin. */
export interface PaymentInfo { qrisImage: string | null; qrisName: string; accounts: BankAccount[]; instructions: string }

/** Paket, harga, pemakaian, tujuan pembayaran, dan riwayat tagihan (semua dari server). */
export interface BillingInfo {
  plan: 'gratis' | 'pro' | 'bisnis' | 'enterprise';
  planUntil: string | null;
  expired: boolean;
  trialAvailable: boolean;
  trialDays: number;
  seats: number;
  prices: { pro: number; bisnis: number };
  periods: Record<'monthly' | 'yearly', { months: number; charged: number }>;
  limits: { members: number | null; activeProjects: number | null; storageBytes: number | null };
  usage: { members: number; activeProjects: number; storageBytes: number };
  paymentsConfigured: boolean;
  paymentInfo: PaymentInfo;
  paymentTtlHours: number;
  canPurchase: boolean;
  pending: PlanPayment | null;
  history: PlanPayment[];
}

/** Katalog paket (publik) dan konfigurasi yang dapat diubah Superadmin. */
export interface PlanLimits { members: number | null; activeProjects: number | null; storageGb: number | null }
export interface PlanCatalogEntry { key: 'gratis' | 'pro' | 'bisnis' | 'enterprise'; name: string; monthly: number | null; desc: string; items: string[]; popular: boolean; limits: PlanLimits }
export interface PlanCatalog { yearlyChargedMonths: number; trialDays: number; plans: PlanCatalogEntry[] }
export interface PlanConfig {
  prices: { pro: number; bisnis: number };
  yearlyChargedMonths: number;
  trialDays: number;
  proBusinessModules: number;
  limits: Record<'gratis' | 'pro' | 'bisnis', PlanLimits>;
  catalog: Record<'gratis' | 'pro' | 'bisnis' | 'enterprise', { desc: string; items: string[] }>;
}

/** Pengaturan tujuan pembayaran (panel superadmin). */
export interface PaymentSettings extends PaymentInfo { uniqueCode: boolean; configured: boolean }
export interface AdminPayment {
  id: number; orderId: string; workspaceId: number; workspaceName: string; buyerName: string; buyerEmail: string;
  plan: string; period: string; seats: number; months: number; baseAmount: number; uniqueCode: number; amount: number;
  status: PaymentStatus; statusLabel: string; method: string; senderName: string; buyerNote: string;
  hasProof: boolean; proofName: string | null;
  createdAt: string | null; submittedAt: string | null; reviewedAt: string | null; paidAt: string | null;
  reviewerName: string; reviewNote: string;
}
export interface AdminPaymentList {
  items: AdminPayment[]; total: number; page: number; pageSize: number; awaitingReviewAll: number;
  summary: { total: number; paidCount: number; paidAmount: number; awaitingReview: number; pending: number; rejected: number; expired: number };
}
export interface PaymentFilter { status?: string; q?: string; from?: string; to?: string; basis?: 'created' | 'paid'; page?: number; pageSize?: number }
const qs = (f: PaymentFilter, extra: Record<string, string> = {}) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v !== undefined && v !== '') u.set(k, String(v));
  const t = u.toString();
  return t ? `?${t}` : '';
};

/** Apa yang BENAR-BENAR aktif di server (bukan klaim UI). */
export interface IntegrationStatus {
  payments: { configured: boolean; method: 'manual' };
  whatsapp: { configured: boolean; reachable: boolean | null; phoneNumber: string | null; accountName: string | null };
  ai: { configured: boolean; model: string | null };
  webhook: { services: string[] };
  email: { configured: boolean };
  google: { configured: boolean };
  storage: { usedBytes: number; files: number };
}

export interface AiBreakdownResult {
  suggestedLabel: string;
  suggestedPriority: 'low' | 'medium' | 'high';
  totalEstimatedHours: string;
  subtasks: { title: string; estimatedMinutes: number }[];
  advice: string;
  /** ai = dihasilkan model AI; template = saran berbasis kata kunci (bukan AI). */
  source: 'ai' | 'template';
  model?: string;
}

export interface AiSummarizeResult {
  projectName: string;
  completionRate: string;
  stats: { total: number; done: number; inProgress: number; review: number; todo: number; overdue: number };
  healthStatus: 'on_track' | 'at_risk' | 'delayed';
  summary: string;
  recommendation: string;
  source: 'analisis';
}

export const api = {
  login: (email: string, password: string) => call<{ token: string; user: ApiUser }>('/auth/login', { method: 'POST', body: { email, password } }),
  loginGoogle: (params: { credential?: string; email?: string; name?: string; invite?: string }) => call<{ token: string; user: ApiUser }>('/auth/google', { method: 'POST', body: params, auth: false }),
  register: (name: string, email: string, password: string, invite?: string) => call<{ token: string; user: ApiUser }>('/auth/register', { method: 'POST', body: { name, email, password, invite } }),
  forgot: (email: string) => call<{ message: string }>('/auth/forgot', { method: 'POST', body: { email }, auth: false }),
  reset: (email: string, token: string, password: string) => call<{ token: string; user: ApiUser }>('/auth/reset', { method: 'POST', body: { email, token, password }, auth: false }),
  me: () => call<{ user: ApiUser }>('/auth/me'),
  updateMe: (name: string) => call<{ user: ApiUser }>('/auth/me', { method: 'PATCH', body: { name } }),
  uploadAvatar: (blob: Blob) => { const f = new FormData(); f.set('avatar', blob, 'avatar.jpg'); return callForm<{ url: string }>('/auth/me/avatar', f); },
  deleteAvatar: () => call<{ ok: boolean }>('/auth/me/avatar', { method: 'DELETE' }),
  logout: () => call<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  pull: () => call<PullResult>('/sync'),
  rev: () => call<{ rev: number }>('/sync/rev'),
  push: (changes: Change[]) => call<{ ok: boolean; rev: number; prev: number }>('/sync', { method: 'POST', body: { changes } }),

  workspaces: () => call<{ workspaces: ApiWorkspace[] }>('/workspaces'),
  createWorkspace: (name: string) => call<{ workspace: { id: number; name: string } }>('/workspaces', { method: 'POST', body: { name } }),
  setDefaultWorkspace: (id: number) => call<{ ok: boolean }>(`/workspaces/${id}/default`, { method: 'POST' }),
  leaveWorkspace: (id: number) => call<{ ok: boolean; defaultWorkspaceId: number | null }>(`/workspaces/${id}/leave`, { method: 'POST' }),

  members: () => call<{ members: ApiMember[] }>('/members'),
  setRole: (id: number, role: string) => call<{ ok: boolean; role: string; role_name?: string }>(`/members/${id}`, { method: 'PATCH', body: { role } }),
  removeMember: (id: number) => call<{ ok: boolean }>(`/members/${id}`, { method: 'DELETE' }),
  invites: () => call<{ invites: ApiInvite[] }>('/invites'),
  invite: (email: string, role: string, projectId?: string, projectRole?: string) => call<{ token: string; email: string; role: Role; role_name?: string; project_id?: string | null; project_name?: string | null; project_role?: string | null; project_role_name?: string | null; emailed: boolean }>('/invites', { method: 'POST', body: { email, role, ...(projectId ? { projectId, projectRole } : {}) } }),
  revokeInvite: (id: number) => call<{ ok: boolean }>(`/invites/${id}`, { method: 'DELETE' }),
  inviteInfo: (token: string) => call<{ email: string; role: Role; role_name?: string; workspace_name: string; has_account: boolean; project_id?: string | null; project_name?: string | null; project_role?: string | null; project_role_name?: string | null }>(`/invites/${encodeURIComponent(token)}`, { auth: false }),
  acceptInvite: (token: string) => call<{ workspace_id: number; user: ApiUser }>('/invites/accept', { method: 'POST', body: { token } }),

  // Peran & izin workspace
  roleCatalog: () => call<ApiRoleCatalog>('/roles/catalog'),
  roles: () => call<{ roles: ApiRole[] }>('/roles'),
  createRole: (body: { name: string; description?: string; permissions?: string[]; duplicateFrom?: number }) => call<{ role: ApiRole }>('/roles', { method: 'POST', body }),
  updateRole: (id: number, body: { name?: string; description?: string | null; permissions?: string[] }) => call<{ role: ApiRole }>(`/roles/${id}`, { method: 'PATCH', body }),
  duplicateRole: (id: number) => call<{ role: ApiRole }>(`/roles/${id}/duplicate`, { method: 'POST', body: {} }),
  resetRole: (id: number) => call<{ role: ApiRole }>(`/roles/${id}/reset`, { method: 'POST', body: {} }),
  deleteRole: (id: number, reassignTo?: number) => call<{ ok: boolean; movedMembers: number }>(`/roles/${id}`, { method: 'DELETE', body: { reassignTo } }),
  auditEvents: (beforeId?: number) => call<{ events: ApiAuditEvent[] }>(`/audit${beforeId ? `?beforeId=${beforeId}` : ''}`),

  employees: () => call<{ employees: ApiEmployee[] }>('/employees'),
  createEmployee: (body: { name: string; userId?: string | null; position?: string; department?: string; joinDate?: string; status?: 'active' | 'inactive' }) => call<{ employee: ApiEmployee }>('/employees', { method: 'POST', body }),
  updateEmployee: (id: string, body: { name?: string; userId?: string | null; position?: string; department?: string; joinDate?: string; status?: 'active' | 'inactive' }) => call<{ employee: ApiEmployee }>(`/employees/${id}`, { method: 'PATCH', body }),
  deleteEmployee: (id: string) => call<{ ok: boolean }>(`/employees/${id}`, { method: 'DELETE' }),
  importEmployees: () => call<{ imported: number; employees: ApiEmployee[] }>('/employees/import', { method: 'POST' }),


  budgets: () => call<{ budgets: ApiBudget[] }>('/budgets'),
  createBudget: (body: { projectId?: string | null; amount: number; periodStart: string; periodEnd: string }) => call<{ budget: ApiBudget }>('/budgets', { method: 'POST', body }),
  updateBudget: (id: string, body: { projectId?: string | null; amount?: number; periodStart?: string; periodEnd?: string }) => call<{ budget: ApiBudget }>(`/budgets/${id}`, { method: 'PATCH', body }),
  deleteBudget: (id: string) => call<{ ok: boolean }>(`/budgets/${id}`, { method: 'DELETE' }),

  projectTemplates: () => call<{ templates: ApiProjectTemplate[] }>('/project-templates'),
  createProjectTemplate: (body: { name: string; tasks: ApiTemplateTask[] }) => call<{ template: ApiProjectTemplate }>('/project-templates', { method: 'POST', body }),
  updateProjectTemplate: (id: string, body: { name?: string; tasks?: ApiTemplateTask[] }) => call<{ template: ApiProjectTemplate }>(`/project-templates/${id}`, { method: 'PATCH', body }),
  deleteProjectTemplate: (id: string) => call<{ ok: boolean }>(`/project-templates/${id}`, { method: 'DELETE' }),

  webhooks: () => call<{ endpoints: ApiWebhook[] }>('/webhooks'),
  createWebhook: (body: { url: string; secret?: string }) => call<{ endpoint: ApiWebhook }>('/webhooks', { method: 'POST', body }),
  updateWebhook: (id: string, body: { url?: string; secret?: string; isActive?: boolean }) => call<{ endpoint: ApiWebhook }>(`/webhooks/${id}`, { method: 'PATCH', body }),
  deleteWebhook: (id: string) => call<{ ok: boolean }>(`/webhooks/${id}`, { method: 'DELETE' }),
  testWebhookEndpoint: (id: string) => call<{ status: string; responseStatus: number | null }>(`/webhooks/${id}/test`, { method: 'POST' }),
  webhookDeliveries: (id: string) => call<{ deliveries: ApiWebhookDelivery[] }>(`/webhooks/${id}/deliveries`),

  integrationLogs: (limit = 25) => call<{ logs: ApiIntegrationLog[] }>(`/integration-logs?limit=${limit}`),

  invoiceReminders: (id: string) => call<{ reminders: ApiInvoiceReminder[] }>(`/invoices/${id}/reminders`),
  sendInvoiceReminder: (id: string) => call<{ reminder: ApiInvoiceReminder; to: string; message: string }>(`/invoices/${id}/reminders`, { method: 'POST' }),

  adminPlanHistory: () => call<{ history: ApiPlanHistoryEntry[] }>('/system/plans/history'),

  projectViews: (projectId: string) => call<{ views: ApiProjectView[] }>(`/projects/${encodeURIComponent(projectId)}/views`),
  rememberProjectView: (projectId: string, type: string, config?: Record<string, unknown>) => call<{ view: ApiProjectView }>(`/projects/${encodeURIComponent(projectId)}/views`, { method: 'POST', body: { type, config } }),
  deleteProjectView: (projectId: string, viewId: string) => call<{ ok: boolean }>(`/projects/${encodeURIComponent(projectId)}/views/${viewId}`, { method: 'DELETE' }),

  tokens: () => call<{ tokens: ApiToken[] }>('/tokens'),
  createToken: (name: string) => call<{ token: string }>('/tokens', { method: 'POST', body: { name } }),
  deleteToken: (id: number) => call<{ ok: boolean }>(`/tokens/${id}`, { method: 'DELETE' }),

  portal: (token: string) => call<PortalData>(`/portal/${encodeURIComponent(token)}`, { auth: false }),

  // ─── Upload Berkas ───
  uploadFile: async (file: File): Promise<UploadResult> => {
    const token = getToken();
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch(BASE + '/upload', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}`, ...wsHeader() } : {}),
      },
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new ApiError(err?.message || 'Gagal mengunggah file.', res.status);
    }
    return res.json();
  },

  // ─── Paket & penagihan ───
  billing: () => call<BillingInfo>('/billing'),
  checkoutPlan: (plan: 'pro' | 'bisnis', period: 'monthly' | 'yearly') => call<PlanPayment>('/billing/checkout', { method: 'POST', body: { plan, period } }),
  planPayment: (orderId: string) => call<PlanPayment>(`/billing/payments/${encodeURIComponent(orderId)}`),
  submitProof: (orderId: string, file: File, extra: { method?: 'qris' | 'bank'; senderName?: string; note?: string }) => {
    const f = new FormData();
    if (extra.method) f.set('method', extra.method);
    if (extra.senderName) f.set('senderName', extra.senderName);
    if (extra.note) f.set('note', extra.note);
    f.set('proof', file);
    return callForm<PlanPayment>(`/billing/payments/${encodeURIComponent(orderId)}/proof`, f);
  },
  ownProof: (orderId: string) => fetchBlob(`/billing/payments/${encodeURIComponent(orderId)}/proof`),
  cancelPayment: (orderId: string) => call<{ ok: boolean }>(`/billing/payments/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' }),
  startTrial: () => call<{ plan: string; planUntil: string; trial: boolean }>('/billing/trial', { method: 'POST' }),

  // ─── Integrasi ───
  integrationStatus: () => call<IntegrationStatus>('/integrations/status'),

  sendWhatsApp: (body: { phone: string; message: string }) =>
    call<{ status: 'accepted'; messageId: string; to: string; sentAt: string; message: string }>('/integrations/whatsapp/send', { method: 'POST', body }),

  aiBreakdown: (body: { title: string; description?: string }) =>
    call<AiBreakdownResult>('/integrations/ai/breakdown', { method: 'POST', body }),
  aiSummarize: (body: { projectId: string }) =>
    call<AiSummarizeResult>('/integrations/ai/summarize', { method: 'POST', body }),
  sendWebhook: (body: { webhookUrl: string; service: 'slack' | 'discord'; title?: string; message: string }) =>
    call<{ status: string; service: string; sentAt: string; message: string }>('/integrations/webhook/send', { method: 'POST', body }),

  // ─── Administrator Sistem (Superadmin) ───
  getSystemStats: () => call<SystemStats>('/system/stats'),
  setWorkspacePlan: (id: number, plan: string, until: string | null) => call<{ id: number; plan: string; planUntil: string | null }>(`/system/workspaces/${id}/plan`, { method: 'PATCH', body: { plan, until } }),
  plans: () => call<PlanCatalog>('/plans', { auth: false }),
  adminPlans: () => call<{ config: PlanConfig; defaults: PlanConfig }>('/system/plans'),
  saveAdminPlans: (config: PlanConfig) => call<{ config: PlanConfig }>('/system/plans', { method: 'PUT', body: config }),
  demoCleanup: (apply: boolean) => call<{ total: number; applied: boolean; workspaces: { id: number; name: string; count: number; byCollection: Record<string, number> }[] }>('/system/demo-cleanup', { method: 'POST', body: { apply } }),
  // Pembayaran paket (superadmin)
  paymentSettings: () => call<PaymentSettings>('/system/payment-settings'),
  savePaymentSettings: (b: { accounts: Omit<BankAccount, 'id'>[]; qrisName: string; instructions: string; uniqueCode: boolean }) =>
    call<PaymentSettings>('/system/payment-settings', { method: 'PUT', body: b }),
  uploadQris: (file: File) => { const f = new FormData(); f.set('qris', file); return callForm<PaymentSettings>('/system/payment-settings/qris', f, 'PUT'); },
  deleteQris: () => call<PaymentSettings>('/system/payment-settings/qris', { method: 'DELETE' }),
  adminPayments: (f: PaymentFilter) => call<AdminPaymentList>(`/system/payments${qs(f)}`),
  adminProof: (id: number) => fetchBlob(`/system/payments/${id}/proof`),
  approvePayment: (id: number, note?: string) => call<{ ok: boolean; item: AdminPayment }>(`/system/payments/${id}/approve`, { method: 'POST', body: { note } }),
  rejectPayment: (id: number, note: string) => call<{ ok: boolean; item: AdminPayment }>(`/system/payments/${id}/reject`, { method: 'POST', body: { note } }),
  exportPayments: (f: PaymentFilter, format: 'csv' | 'xlsx') => fetchBlob(`/system/payments/export${qs({ ...f, page: undefined, pageSize: undefined }, { format })}`),
  getSystemWorkspaces: () => call<{ workspaces: SystemWorkspace[] }>('/system/workspaces'),
  getSystemUsers: () => call<{ users: SystemUser[] }>('/system/users'),
  deleteSystemUser: (id: number) => call<{ message: string }>(`/system/users/${id}`, { method: 'DELETE' }),
  updateSystemUserRole: (id: number, role: string) => call<{ message: string; role: string }>(`/system/users/${id}/role`, { method: 'PATCH', body: { role } }),
  getSystemAdmins: () => call<{ admins: ApiPlatformAdmin[] }>('/system/admins'),
  grantSystemAdmin: (body: { userId?: number; email?: string; note?: string }) => call<{ ok: boolean; admin: { user_id: number; name: string; email: string } }>('/system/admins', { method: 'POST', body }),
  revokeSystemAdmin: (userId: number) => call<{ ok: boolean }>(`/system/admins/${userId}`, { method: 'DELETE' }),
};

export interface SystemStats {
  totalUsers: number;
  totalWorkspaces: number;
  totalRecords: number;
  totalUploads: number;
  storageBytes: number;
  serverUptimeSeconds: number;
  nodeVersion: string;
  memoryUsageMB: number;
  database: string;
  dbLatencyMs: number;
  websocket: string;
  timestamp: string;
}

export interface SystemWorkspace {
  id: number;
  name: string;
  plan: 'gratis' | 'pro' | 'bisnis' | 'enterprise';
  planUntil: string | null;
  ownerName: string;
  ownerEmail: string;
  memberCount: number;
  recordCount: number;
  createdAt: string;
}

export interface SystemUser {
  id: number;
  name: string;
  email: string;
  role: string;
  roleName?: string;
  workspaceId: number;
  workspaceName: string;
  is_superadmin?: boolean;
  createdAt: string;
}

export const API_BASE = BASE;
