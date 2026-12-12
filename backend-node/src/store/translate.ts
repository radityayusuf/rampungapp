/**
 * Jembatan antara tabel relasional dan kontrak API sinkronisasi lama.
 * Frontend mengirim/menerima 16 koleksi JSON camelCase; semua data disimpan di tabel normal
 * dan dibaca langsung dari kolom relasional (tanpa data_json snapshot).
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { PLAN_LABEL, Plan, effectivePlan, sanitizeModules } from '../services/plans';
import { effectiveRole } from '../services/membership';
import type { AuthenticatedUser } from '../types';

type Obj = Record<string, any>;
type Tx = Prisma.TransactionClient;

export const COLLECTIONS = [
  'workspace', 'members', 'spaces', 'projects', 'tasks', 'comments', 'activities', 'notifications',
  'timeEntries', 'clients', 'deals', 'invoices', 'expenses', 'attendances', 'leaves', 'automations',
] as const;
export type CollectionName = typeof COLLECTIONS[number];

const DOMAIN = [
  'projects', 'tasks', 'comments', 'activities', 'notifications', 'timeEntries', 'clients',
  'deals', 'invoices', 'expenses', 'attendances', 'leaves', 'automations', 'spaces',
] as const;

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
/** Awalan kunci tiket: huruf besar/angka, diawali huruf, 2–10 karakter. Nilai lain diabaikan (kembali dihitung dari nama). */
const ticketKey = (v: unknown): string | null => {
  const k = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return /^[A-Z][A-Z0-9]{1,9}$/.test(k) ? k : null;
};
const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  if (v != null && typeof v === 'object' && typeof (v as any).toNumber === 'function') {
    const n = (v as any).toNumber();
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const bool = (v: unknown): boolean => v === true;
const dec = (v: unknown): number => num(v) ?? 0;
const MONEY_MAX = 9_999_999_999_999.99;
const money = (v: unknown, fallback = 0): number => {
  const n = num(v);
  if (n === null || !Number.isFinite(n)) return fallback;
  return Math.round(Math.max(-MONEY_MAX, Math.min(MONEY_MAX, n)) * 100) / 100;
};
const date = (v: unknown): Date | null => {
  if (!v || typeof v !== 'string') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const isoDate = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const isoTime = (v: unknown): string | null => {
  const d = date(v);
  return d ? d.toISOString() : null;
};
const numericId = (v: unknown): bigint | null => {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number' && Number.isInteger(v)) return BigInt(v);
  if (typeof v === 'string') {
    const m = /^u(\d+)$/.exec(v.trim());
    if (m) return BigInt(m[1]);
    if (/^\d+$/.test(v.trim())) return BigInt(v.trim());
  }
  return null;
};

const PALETTE = ['#B4530B', '#0B7A6B', '#1D5FA8', '#6B46C1', '#9A3F0B', '#0F9D8A'];
const initialsOf = (name: string) => {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? p[0]?.[1] ?? '')).toUpperCase();
};

function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 100) || 'workspace';
  return `${base}-${Math.random().toString(36).slice(2, 8)}`;
}
export { slugify };

const asObj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function userIdString(id: bigint | number | null | undefined): string | null {
  if (id === null || id === undefined) return null;
  return `u${id}`;
}

function projectStatus(v: unknown): 'active' | 'archived' | 'completed' | 'on_hold' {
  const s = str(v);
  if (s === 'completed') return 'completed';
  if (s === 'on_hold') return 'on_hold';
  if (s === 'archived') return 'archived';
  return 'active';
}
function clientStatus(v: unknown): 'active' | 'inactive' | 'lead' {
  const s = str(v);
  if (s === 'active') return 'active';
  if (s === 'past' || s === 'inactive') return 'inactive';
  return 'lead';
}
function invoiceStatus(v: unknown): 'draft' | 'sent' | 'paid' | 'overdue' | 'void' {
  const s = str(v);
  if (s === 'paid') return 'paid';
  if (s === 'void') return 'void';
  if (s === 'overdue') return 'overdue';
  if (s === 'sent') return 'sent';
  return 'draft';
}
function taskPriority(v: unknown): 'low' | 'medium' | 'high' | 'urgent' {
  const s = str(v);
  if (s === 'low' || s === 'high' || s === 'urgent') return s;
  return 'medium';
}

/* ─── Loaders ─── */

async function workspaceStamp(wsId: bigint): Promise<Obj> {
  const ws = await prisma.workspaces.findUnique({
    where: { id: wsId },
    select: {
      id: true, name: true, plan: { select: { code: true, storage_bytes: true } },
      plan_until: true, whatsapp_number: true, whatsapp_connected: true, storage_used_bytes: true,
      company_profile: { take: 1 }, modules: { select: { module: { select: { code: true } } } },
      rates: { where: { user_id: null }, take: 1 },
    },
  });
  if (!ws) return { id: 'ws-main' };
  const rawPlan = ws.plan.code === 'business' ? 'bisnis' : ws.plan.code === 'free' ? 'gratis' : ws.plan.code;
  const plan: Plan = effectivePlan({ plan: rawPlan as any, plan_until: ws.plan_until });
  const enabled: Record<string, boolean> = {
    timeTracking: false, crm: false, finance: false, sdm: false, integrations: false, aiAssistant: false,
  };
  if (plan !== 'gratis') {
    for (const m of ws.modules) {
      const code = m.module.code;
      if (code === 'time_tracking') enabled.timeTracking = true;
      if (code === 'crm') enabled.crm = true;
      if (code === 'finance') enabled.finance = true;
      if (code === 'hr') enabled.sdm = true;
    }
    if (plan === 'bisnis' || plan === 'enterprise') {
      enabled.integrations = true;
      enabled.aiAssistant = true;
    }
  }
  const cp = ws.company_profile[0];
  return {
    id: 'ws-main',
    name: ws.name,
    plan,
    planUntil: plan === 'gratis' || !ws.plan_until ? null : ws.plan_until.toISOString(),
    enabledModules: sanitizeModules(plan, enabled),
    whatsappNumber: ws.whatsapp_number ?? '',
    whatsappConnected: ws.whatsapp_connected,
    hourlyRate: ws.rates[0] ? dec(ws.rates[0].hourly_rate) : 0,
    storageUsedMB: Math.round((Number(ws.storage_used_bytes) / 1024 ** 2) * 100) / 100,
    storageMaxMB: ws.plan.storage_bytes === null ? 0 : Math.round((Number(ws.plan.storage_bytes) / 1024 ** 2) * 100) / 100,
    ...(cp ? {
      company: {
        name: cp.name, address: cp.address ?? '', email: cp.email ?? '', phone: cp.phone ?? '',
        npwp: cp.tax_id ?? '', bankName: cp.bank_name ?? '', bankNumber: cp.bank_number ?? '', bankHolder: cp.bank_holder ?? '',
        prefix: cp.prefix ?? '', note: cp.note ?? '',
      },
    } : {}),
  };
}

async function memberRows(wsId: bigint): Promise<Obj[]> {
  const rows = await prisma.workspace_members.findMany({
    where: { workspace_id: wsId },
    orderBy: { id: 'asc' },
    select: {
      role: true,
      user: { select: { id: true, name: true, email: true, email_verified_at: true, phone: true, title: true, is_superadmin: true, avatar_color: true, avatar_url: true } },
    },
  });
  const result: Obj[] = rows.map((r, i) => {
    const role = effectiveRole(r.user, r.role);
    const base: Obj = {
      id: `u${r.user.id}`,
      name: r.user.name,
      shortName: r.user.name.trim().split(/\s+/)[0],
      initials: initialsOf(r.user.name),
      color: r.user.avatar_color || PALETTE[i % PALETTE.length],
      email: r.user.email,
      role,
      title: r.user.title ?? (role === 'owner' || role === 'superadmin' ? 'Pemilik' : role === 'admin' ? 'Admin' : 'Anggota'),
    };
    if (r.user.phone) base.phone = r.user.phone;
    if (r.user.avatar_url) base.avatarUrl = r.user.avatar_url;
    return base;
  });
  const snapshots = await prisma.member_snapshots.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' } });
  for (const s of snapshots) {
    result.push({
      id: s.rid,
      name: s.name,
      shortName: s.name.trim().split(/\s+/)[0],
      initials: initialsOf(s.name),
      color: s.color || PALETTE[result.length % PALETTE.length],
      email: s.email ?? '',
      role: s.role || 'member',
      ...(s.title ? { title: s.title } : {}),
      ...(s.phone ? { phone: s.phone } : {}),
      ...(s.avatar_url ? { avatarUrl: s.avatar_url } : {}),
    });
  }
  return result;
}

async function loadTasks(wsId: bigint): Promise<Obj[]> {
  const [rows, watchers, deps, timeSums, attachments, childRows, childWatchers, childDeps, childTimeSums, childAtts] = await Promise.all([
    prisma.tasks.findMany({ where: { workspace_id: wsId, parent_task_id: null, deleted_at: null }, orderBy: { id: 'asc' } }),
    prisma.task_watchers.findMany({ where: { task: { workspace_id: wsId } }, select: { task_id: true, user_id: true } }),
    prisma.task_dependencies.findMany({ where: { task: { workspace_id: wsId } }, select: { task_id: true, depends_on: { select: { rid: true } } } }),
    prisma.time_entries.groupBy({ by: ['task_id'], where: { workspace_id: wsId, task_id: { not: null } }, _sum: { duration_seconds: true } }),
    prisma.uploads.findMany({ where: { workspace_id: wsId, task_id: { not: null } }, select: { id: true, task_id: true, original_name: true, size: true, created_at: true, stored_name: true } }),
    prisma.tasks.findMany({ where: { workspace_id: wsId, parent_task_id: { not: null }, deleted_at: null }, orderBy: { id: 'asc' } }),
    prisma.task_watchers.findMany({ where: { task: { workspace_id: wsId, parent_task_id: { not: null } } }, select: { task_id: true, user_id: true } }),
    prisma.task_dependencies.findMany({ where: { task: { workspace_id: wsId, parent_task_id: { not: null } } }, select: { task_id: true, depends_on: { select: { rid: true } } } }),
    prisma.time_entries.groupBy({ by: ['task_id'], where: { workspace_id: wsId, task: { parent_task_id: { not: null } } }, _sum: { duration_seconds: true } }),
    prisma.uploads.findMany({ where: { workspace_id: wsId, task: { parent_task_id: { not: null } } }, select: { id: true, task_id: true, original_name: true, size: true, created_at: true, stored_name: true } }),
  ]);

  const watchMap = new Map<string, string[]>();
  for (const w of watchers) {
    const k = String(w.task_id);
    watchMap.set(k, [...(watchMap.get(k) ?? []), `u${w.user_id}`]);
  }
  const depMap = new Map<string, string[]>();
  for (const d of deps) {
    const k = String(d.task_id);
    if (d.depends_on.rid) depMap.set(k, [...(depMap.get(k) ?? []), d.depends_on.rid]);
  }
  const secMap = new Map<string, number>();
  for (const s of timeSums) if (s.task_id) secMap.set(String(s.task_id), s._sum.duration_seconds ?? 0);
  const attMap = new Map<string, Obj[]>();
  for (const a of attachments) {
    const k = String(a.task_id);
    attMap.set(k, [...(attMap.get(k) ?? []), {
      id: String(a.id), name: a.original_name,
      size: formatSize(Number(a.size)), uploadedAt: a.created_at?.toISOString() ?? new Date().toISOString(),
      url: `/api/uploads/${a.stored_name}`,
    }]);
  }

  // Child tasks indexed by parent id
  const cWatch = new Map<string, string[]>();
  for (const w of childWatchers) { const k = String(w.task_id); cWatch.set(k, [...(cWatch.get(k) ?? []), `u${w.user_id}`]); }
  const cDep = new Map<string, string[]>();
  for (const d of childDeps) { const k = String(d.task_id); if (d.depends_on.rid) cDep.set(k, [...(cDep.get(k) ?? []), d.depends_on.rid]); }
  const cSec = new Map<string, number>();
  for (const s of childTimeSums) if (s.task_id) cSec.set(String(s.task_id), s._sum.duration_seconds ?? 0);
  const cAtt = new Map<string, Obj[]>();
  for (const a of childAtts) { const k = String(a.task_id); cAtt.set(k, [...(cAtt.get(k) ?? []), { id: String(a.id), name: a.original_name, size: formatSize(Number(a.size)), uploadedAt: a.created_at?.toISOString() ?? new Date().toISOString(), url: `/api/uploads/${a.stored_name}` }]); }
  const childrenByParent = new Map<string, any[]>();
  for (const c of childRows) {
    const pid = String(c.parent_task_id);
    childrenByParent.set(pid, [...(childrenByParent.get(pid) ?? []), c]);
  }

  const taskToApi = (t: any, childMode: boolean): Obj => {
    const kid = String(t.id);
    const wMap = childMode ? cWatch : watchMap;
    const dMap = childMode ? cDep : depMap;
    const sMap = childMode ? cSec : secMap;
    const aMap = childMode ? cAtt : attMap;
    const base: Obj = {
      id: t.rid ?? String(t.id),
      projectId: t.project?.rid ?? (t.project_id ? String(t.project_id) : ''),
      title: t.title,
      description: t.description ?? '',
      status: t.status,
      priority: t.priority,
      assigneeId: t.assignee_id ? `u${t.assignee_id}` : '',
      watcherIds: wMap.get(kid) ?? [],
      label: t.label ?? 'Manajemen',
      startDate: t.start_date ?? '',
      dueDate: t.due_date ?? '',
      isMilestone: !!t.is_milestone,
      ...(t.estimated_hours !== null ? { estimatedHours: Number(t.estimated_hours) } : {}),
      loggedSeconds: sMap.get(kid) ?? 0,
      dependencies: dMap.get(kid) ?? [],
      attachments: aMap.get(kid) ?? [],
      createdBy: t.created_by ? `u${t.created_by}` : '',
      createdAt: t.created_at?.toISOString() ?? new Date().toISOString(),
      updatedAt: t.updated_at?.toISOString() ?? new Date().toISOString(),
      ...(t.completed_at ? { completedAt: t.completed_at.toISOString() } : {}),
      ...(t.num !== null ? { num: t.num } : {}),
    };
    if (!childMode) {
      const kids = childrenByParent.get(kid) ?? [];
      base.subtasks = kids.map((k) => ({
        id: k.rid ?? String(k.id),
        title: k.title,
        completed: k.status === 'done',
        ...(k.assignee_id ? { assigneeId: `u${k.assignee_id}` } : {}),
      }));
    } else {
      base.subtasks = [];
    }
    return base;
  };

  // We need project rid for each task. Fetch task rows with project rid.
  // We already have rows; let us re-query with project select to be safe.
  const rowsWithProject = await prisma.tasks.findMany({
    where: { workspace_id: wsId, parent_task_id: null, deleted_at: null }, orderBy: { id: 'asc' },
    include: { project: { select: { rid: true } } },
  });
  const childWithProject = await prisma.tasks.findMany({
    where: { workspace_id: wsId, parent_task_id: { not: null }, deleted_at: null }, orderBy: { id: 'asc' },
    include: { project: { select: { rid: true } } },
  });
  // rebuild childrenByParent with project-included rows
  const childrenByParent2 = new Map<string, any[]>();
  for (const c of childWithProject) {
    const pid = String(c.parent_task_id);
    childrenByParent2.set(pid, [...(childrenByParent2.get(pid) ?? []), c]);
  }
  // override closure
  const taskToApi2 = (t: any, childMode: boolean): Obj => {
    const kid = String(t.id);
    const wMap = childMode ? cWatch : watchMap;
    const dMap = childMode ? cDep : depMap;
    const sMap = childMode ? cSec : secMap;
    const aMap = childMode ? cAtt : attMap;
    const base: Obj = {
      id: t.rid ?? String(t.id),
      projectId: t.project?.rid ?? '',
      title: t.title,
      description: t.description ?? '',
      status: t.status,
      priority: t.priority,
      assigneeId: t.assignee_id ? `u${t.assignee_id}` : '',
      watcherIds: wMap.get(kid) ?? [],
      label: t.label ?? 'Manajemen',
      startDate: t.start_date ?? '',
      dueDate: t.due_date ?? '',
      isMilestone: !!t.is_milestone,
      ...(t.estimated_hours !== null && t.estimated_hours !== undefined ? { estimatedHours: Number(t.estimated_hours) } : {}),
      loggedSeconds: sMap.get(kid) ?? 0,
      dependencies: dMap.get(kid) ?? [],
      attachments: aMap.get(kid) ?? [],
      createdBy: t.created_by ? `u${t.created_by}` : '',
      createdAt: t.created_at?.toISOString() ?? new Date().toISOString(),
      updatedAt: t.updated_at?.toISOString() ?? new Date().toISOString(),
      ...(t.completed_at ? { completedAt: t.completed_at.toISOString() } : {}),
      ...(t.num !== null && t.num !== undefined ? { num: t.num } : {}),
    };
    if (!childMode) {
      const kids = childrenByParent2.get(kid) ?? [];
      base.subtasks = kids.map((k) => ({
        id: k.rid ?? String(k.id),
        title: k.title,
        completed: k.status === 'done',
        ...(k.assignee_id ? { assigneeId: `u${k.assignee_id}` } : {}),
      }));
    } else {
      base.subtasks = [];
    }
    return base;
  };

  return rowsWithProject.map((t) => taskToApi2(t, false));
}

function formatSize(bytes: number): string {
  if (bytes > 1e6) return `${(bytes / 1e6).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export async function loadCollections(wsId: bigint): Promise<{ collections: Record<string, Obj[]>; count: number }> {
  const out: Record<string, Obj[]> = {};
  for (const c of COLLECTIONS) out[c] = [];

  const [ws, members, spaces, projects, tasks, comments, notifications, timeEntries, clients, deals,
    invoices, expenses, attendances, leaves, automations, auditLogs, projectMembers, expensesByProject] = await Promise.all([
    workspaceStamp(wsId),
    memberRows(wsId),
    prisma.spaces.findMany({ where: { workspace_id: wsId, deleted_at: null }, orderBy: { id: 'asc' } }),
    prisma.projects.findMany({ where: { workspace_id: wsId, deleted_at: null }, orderBy: { id: 'asc' }, include: { space: { select: { rid: true } } } }),
    loadTasks(wsId),
    prisma.task_comments.findMany({ where: { workspace_id: wsId, deleted_at: null }, orderBy: { id: 'asc' }, include: { task: { select: { rid: true } } } }),
    prisma.notifications.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' }, include: { task: { select: { rid: true } } } }),
    prisma.time_entries.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' }, include: { task: { select: { rid: true } }, project: { select: { rid: true } } } }),
    prisma.clients.findMany({ where: { workspace_id: wsId, deleted_at: null }, orderBy: { id: 'asc' } }),
    prisma.deals.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' }, include: { client: { select: { rid: true } } } }),
    prisma.invoices.findMany({ where: { workspace_id: wsId, deleted_at: null }, orderBy: { id: 'asc' }, include: { client: { select: { rid: true } }, project: { select: { rid: true } }, items: { orderBy: { id: 'asc' } } } }),
    prisma.expenses.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' }, include: { project: { select: { rid: true } } } }),
    prisma.attendances.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' } }),
    prisma.leave_requests.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' } }),
    prisma.automation_rules.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' } }),
    prisma.audit_logs.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'asc' } }),
    prisma.project_members.findMany({ where: { project: { workspace_id: wsId } }, select: { project_id: true, user_id: true } }),
    prisma.expenses.groupBy({ by: ['project_id'], where: { workspace_id: wsId, project_id: { not: null } }, _sum: { amount: true } }),
  ]);

  const membersByProject = new Map<string, string[]>();
  for (const pm of projectMembers) {
    const k = String(pm.project_id);
    membersByProject.set(k, [...(membersByProject.get(k) ?? []), `u${pm.user_id}`]);
  }
  const spentByProject = new Map<string, number>();
  for (const e of expensesByProject) if (e.project_id) spentByProject.set(String(e.project_id), dec(e._sum.amount));

  out.workspace = [ws];
  out.members = members;
  out.spaces = spaces.map((s) => ({ id: s.rid ?? String(s.id), name: s.name, description: s.description ?? '' }));
  out.projects = projects.map((p) => ({
    id: p.rid ?? String(p.id),
    spaceId: p.space?.rid ?? (p.space_id ? String(p.space_id) : ''),
    name: p.name,
    shortName: p.short_name ?? p.name,
    ...(p.ticket_key ? { key: p.ticket_key } : {}),
    description: p.description ?? '',
    ...(p.client_id ? { clientId: p.client_id } : {}),
    budget: dec(p.budget),
    spent: spentByProject.get(String(p.id)) ?? 0,
    startDate: p.start_date ?? '',
    dueDate: p.due_date ?? '',
    status: p.status,
    docsContent: p.docs_content ?? '',
    memberIds: membersByProject.get(String(p.id)) ?? [],
    clientPortalEnabled: !!p.client_portal_enabled,
    ...(p.portal_token ? { portalToken: p.portal_token } : {}),
  }));
  out.tasks = tasks;
  out.comments = comments.map((c) => ({
    id: c.rid ?? String(c.id),
    taskId: c.task?.rid ?? '',
    userId: `u${c.user_id}`,
    content: c.body,
    createdAt: c.created_at?.toISOString() ?? new Date().toISOString(),
  }));
  out.notifications = notifications.map((n) => ({
    id: n.rid ?? String(n.id),
    userId: `u${n.user_id}`,
    actorId: n.actor_id ? `u${n.actor_id}` : 'system',
    kind: n.type,
    text: n.message,
    ...(n.task?.rid || n.task_rid ? { taskId: n.task?.rid ?? n.task_rid } : {}),
    read: !!n.read_at,
    createdAt: n.created_at?.toISOString() ?? new Date().toISOString(),
  }));
  out.timeEntries = timeEntries.map((t) => ({
    id: t.rid ?? String(t.id),
    ...(t.task?.rid ? { taskId: t.task.rid } : {}),
    taskTitle: t.task_title_snapshot ?? '',
    ...(t.project?.rid ? { projectId: t.project.rid } : {}),
    userId: `u${t.user_id}`,
    date: t.started_at.toISOString().slice(0, 10),
    durationSeconds: t.duration_seconds,
    isBillable: !!t.billable,
    ...(t.note ? { note: t.note } : {}),
  }));
  out.clients = clients.map((c) => ({
    id: c.rid ?? String(c.id), company: c.company_name, contact: c.contact_name ?? '', email: c.email ?? '',
    phone: c.phone ?? '', status: c.status === 'inactive' ? 'past' : c.status,
  }));
  out.deals = deals.map((d) => ({
    id: d.rid ?? String(d.id), clientId: d.client?.rid ?? '', need: d.title, value: dec(d.value),
    stage: d.stage, nextAction: d.next_action ?? '', urgent: !!d.urgent,
    createdAt: d.created_at?.toISOString() ?? new Date().toISOString(),
    ...(d.closed_at ? { closedAt: d.closed_at.toISOString() } : {}),
  }));
  out.invoices = invoices.map((inv) => ({
    id: inv.rid ?? String(inv.id),
    number: inv.number,
    clientId: inv.client?.rid ?? '',
    ...(inv.project?.rid ? { projectId: inv.project.rid } : {}),
    items: inv.items.map((it) => ({ description: it.description, qty: dec(it.qty), price: dec(it.unit_price), amount: dec(it.amount) })),
    issueDate: inv.issue_date,
    dueDate: inv.due_date,
    status: inv.status === 'paid' ? 'paid' : inv.status === 'void' ? 'void' : 'unpaid',
    ...(inv.paid_at ? { paidAt: inv.paid_at.toISOString() } : {}),
    ...(inv.voided_at ? { voidAt: inv.voided_at.toISOString() } : {}),
    ...(inv.tax_rate !== null ? { taxRate: dec(inv.tax_rate) } : {}),
    ...(inv.notes ? { note: inv.notes } : {}),
    ...((inv.bill_to_company || inv.bill_to_contact) ? { billTo: { company: inv.bill_to_company ?? '', contact: inv.bill_to_contact ?? '' } } : {}),
    ...(inv.payment_method ? { paymentMethod: inv.payment_method } : {}),
    ...(inv.payment_ref ? { paymentRef: inv.payment_ref } : {}),
  }));
  out.expenses = expenses.map((e) => ({
    id: e.rid ?? String(e.id), projectId: e.project?.rid ?? '', category: e.category,
    title: e.note ?? '', amount: dec(e.amount), date: e.date,
  }));
  out.attendances = attendances.map((a) => ({
    id: a.rid ?? String(a.id), userId: `u${a.user_id}`, date: a.date, checkIn: a.check_in,
    ...(a.check_out ? { checkOut: a.check_out } : {}), status: a.status, ...(a.location ? { location: a.location } : {}),
  }));
  out.leaves = leaves.map((l) => ({
    id: l.rid ?? String(l.id), userId: `u${l.user_id}`, type: l.type, startDate: l.start_date, endDate: l.end_date,
    ...(l.reason ? { reason: l.reason } : {}), status: l.status,
  }));
  out.automations = automations.map((a) => {
    let action: any = {};
    try { action = JSON.parse(a.action_json || '{}'); } catch {}
    return {
      id: a.rid ?? String(a.id), name: a.name ?? 'Otomasi', trigger: a.trigger_type,
      ...(action.value ? { triggerValue: action.value } : {}),
      action: action.action ?? 'notify_assignee', isActive: !!a.is_active, runCount: a.run_count,
    };
  });
  out.activities = auditLogs.map((a) => ({
    id: String(a.id), userId: a.actor_id ? `u${a.actor_id}` : 'system', text: a.action,
    ...(a.task_rid ? { taskId: a.task_rid } : {}),
    ...(a.project_rid ? { projectId: a.project_rid } : {}),
    createdAt: a.created_at?.toISOString() ?? new Date().toISOString(),
  }));

  let count = 0;
  for (const c of DOMAIN) count += out[c].length;
  return { collections: out, count };
}
/* ─── Read single record ─── */

const normRid = (v: string) => v.trim().toLowerCase();

export async function readRecord(wsId: bigint, collection: string, rid: string): Promise<Obj | null> {
  if (collection === 'workspace') {
    return { rid: 'ws-main', data: await workspaceStamp(wsId) };
  }
  if (collection === 'members') {
    const m = (await memberRows(wsId)).find((x) => normRid(x.id) === normRid(rid));
    return m ? { rid: m.id, data: m } : null;
  }
  const all = await loadCollections(wsId);
  const list = all.collections[collection] ?? [];
  const found = list.find((x) => normRid(String(x.id)) === normRid(rid));
  return found ? { rid: String(found.id), data: found } : null;
}

export async function findByRid(wsId: bigint, rid: string): Promise<Obj | null> {
  for (const c of COLLECTIONS) {
    const found = await readRecord(wsId, c, rid);
    if (found) return found.data;
  }
  return null;
}

export async function findByRidAny(rid: string): Promise<Obj | null> {
  const m = /^u(\d+)$/.exec(rid);
  if (m) {
    const u = await prisma.users.findUnique({ where: { id: BigInt(m[1]) } });
    if (u) {
      const mem = await prisma.workspace_members.findFirst({ where: { user_id: u.id }, select: { role: true, workspace_id: true } });
      if (mem) {
        const full = await readRecord(mem.workspace_id, 'members', rid);
        if (full) return { ...full.data, collection: 'members' };
      }
      return { id: rid, name: u.name, email: u.email, role: u.is_superadmin ? 'superadmin' : 'member', collection: 'members' };
    }
  }
  const tables: Array<[string, any]> = [
    ['projects', prisma.projects], ['tasks', prisma.tasks], ['spaces', prisma.spaces],
    ['comments', prisma.task_comments], ['notifications', prisma.notifications],
    ['timeEntries', prisma.time_entries], ['clients', prisma.clients], ['deals', prisma.deals],
    ['invoices', prisma.invoices], ['expenses', prisma.expenses], ['attendances', prisma.attendances],
    ['leaves', prisma.leave_requests], ['automations', prisma.automation_rules],
  ];
  for (const [collection, table] of tables) {
    const row = await table.findFirst({ where: { rid }, select: { workspace_id: true, rid: true } });
    if (row?.workspace_id) {
      const full = await readRecord(row.workspace_id, collection, row.rid ?? rid);
      if (full) return { ...full.data, collection };
      return { id: row.rid ?? rid, collection };
    }
  }
  const member = await prisma.member_snapshots.findFirst({ where: { rid }, select: { workspace_id: true, rid: true } });
  if (member) {
    const full = await readRecord(member.workspace_id, 'members', member.rid);
    if (full) return { ...full.data, collection: 'members' };
  }
  return null;
}

/* ─── Apply changes ─── */

async function resolveUser(v: unknown): Promise<bigint | null> { return numericId(v); }
async function resolveRid(tx: Tx, model: 'project' | 'task' | 'client' | 'space', rid: unknown): Promise<bigint | null> {
  const s = str(rid);
  if (!s) return null;
  const row = model === 'project'
    ? await tx.projects.findFirst({ where: { rid: s }, select: { id: true } })
    : model === 'task'
      ? await tx.tasks.findFirst({ where: { rid: s }, select: { id: true } })
      : model === 'client'
        ? await tx.clients.findFirst({ where: { rid: s }, select: { id: true } })
        : await tx.spaces.findFirst({ where: { rid: s }, select: { id: true } });
  return row?.id ?? null;
}

async function syncProjectMembers(tx: Tx, projectId: bigint, memberIds: unknown) {
  await tx.project_members.deleteMany({ where: { project_id: projectId } });
  for (const mid of arr(memberIds)) {
    const uid = numericId(mid);
    if (uid) await tx.project_members.create({ data: { project_id: projectId, user_id: uid } }).catch(() => undefined);
  }
}

function attachmentStoredName(url: unknown): string | null {
  const s = str(url);
  if (!s) return null;
  const clean = s.split('?')[0].split('#')[0];
  const name = clean.replace(/\\/g, '/').split('/').pop();
  return name ? decodeURIComponent(name) : null;
}

async function syncTaskAttachments(tx: Tx, wsId: bigint, taskId: bigint, attachments: unknown) {
  const list = arr(attachments).map(asObj);
  const keep = new Set<string>();
  for (const a of list) {
    const stored = attachmentStoredName(a.url);
    if (!stored) continue;
    keep.add(stored);
    await tx.uploads.updateMany({
      where: { workspace_id: wsId, stored_name: stored },
      data: { task_id: taskId },
    });
  }
  // Lepas lampiran yang sudah dihapus dari tugas. File tetap ada di storage/workspace.
  const linked = await tx.uploads.findMany({ where: { workspace_id: wsId, task_id: taskId }, select: { id: true, stored_name: true } });
  const removeIds = linked.filter((u) => !keep.has(u.stored_name)).map((u) => u.id);
  if (removeIds.length) await tx.uploads.updateMany({ where: { id: { in: removeIds } }, data: { task_id: null } });
}

/** Samakan pivot label dengan teks label pada tugas (kontrak sync tetap teks tunggal). */
async function syncTaskLabelPivot(tx: Tx, wsId: bigint, taskId: bigint, labelName: unknown) {
  await tx.task_label_pivot.deleteMany({ where: { task_id: taskId } });
  const name = typeof labelName === 'string' ? labelName.trim().slice(0, 80) : '';
  if (!name) return;
  let label = await tx.task_labels.findFirst({ where: { workspace_id: wsId, name } });
  if (!label) label = await tx.task_labels.create({ data: { workspace_id: wsId, name } });
  await tx.task_label_pivot.create({ data: { task_id: taskId, label_id: label.id } }).catch(() => undefined);
}

async function syncSubtasks(tx: Tx, wsId: bigint, parent: any, subtasks: unknown, projectId: bigint | null) {
  const list = arr(subtasks).map(asObj);
  const keepRids = list.map((s) => str(s.id)).filter(Boolean) as string[];
  // delete removed subtasks
  await tx.tasks.deleteMany({ where: { workspace_id: wsId, parent_task_id: parent.id, ...(keepRids.length ? { rid: { notIn: keepRids } } : {}) } });
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    const rid = str(s.id) ?? `st-${parent.rid}-${i}`;
    const found = await tx.tasks.findFirst({ where: { workspace_id: wsId, rid } });
    const values: any = {
      workspace_id: wsId, project_id: projectId, parent_task_id: parent.id,
      title: str(s.title) || 'Subtask', description: '',
      status: bool(s.completed) ? 'done' : 'todo', priority: 'medium',
      assignee_id: numericId(s.assigneeId), due_date: null, position: i,
      completed_at: bool(s.completed) ? new Date() : null, rid,
      created_by: parent.created_by,
    };
    if (found) await tx.tasks.update({ where: { id: found.id }, data: values });
    else await tx.tasks.create({ data: values });
  }
}

export async function applyChange(tx: Tx, wsId: bigint, user: AuthenticatedUser, collection: string, rid: string, data: Obj | null): Promise<void> {
  const remove = data === null || data === undefined;
  const uid = await resolveUser(user.id);

  switch (collection) {
    case 'workspace': {
      if (remove) return;
      await tx.workspaces.update({ where: { id: wsId }, data: { name: str(data.name) || `Workspace ${wsId}` } });
      const cp = asObj(data.company);
      if (Object.keys(cp).length) {
        await tx.company_profiles.upsert({
          where: { workspace_id: wsId },
          create: { workspace_id: wsId, name: str(cp.name) || 'Perusahaan', address: str(cp.address), tax_id: str(cp.npwp), email: str(cp.email), phone: str(cp.phone), prefix: str(cp.prefix), note: str(cp.note), bank_name: str(cp.bankName), bank_number: str(cp.bankNumber), bank_holder: str(cp.bankHolder) },
          update: { name: str(cp.name) || 'Perusahaan', address: str(cp.address), tax_id: str(cp.npwp), email: str(cp.email), phone: str(cp.phone), prefix: str(cp.prefix), note: str(cp.note), bank_name: str(cp.bankName), bank_number: str(cp.bankNumber), bank_holder: str(cp.bankHolder) },
        });
      }
      if (data.hourlyRate !== undefined) {
        const rate = money(data.hourlyRate);
        const existing = await tx.workspace_rates.findFirst({ where: { workspace_id: wsId, user_id: null } });
        if (existing) await tx.workspace_rates.update({ where: { id: existing.id }, data: { hourly_rate: rate } });
        else await tx.workspace_rates.create({ data: { workspace_id: wsId, user_id: null, hourly_rate: rate } });
      }
      if (data.enabledModules && (user.role === 'owner' || user.role === 'admin' || user.role === 'superadmin')) {
        const wanted = asObj(data.enabledModules);
        const codes: Array<[string, 'time_tracking' | 'crm' | 'finance' | 'hr']> = [['timeTracking', 'time_tracking'], ['crm', 'crm'], ['finance', 'finance'], ['sdm', 'hr']];
        for (const [key, code] of codes) {
          const module = await tx.modules.findUnique({ where: { code } });
          if (!module) continue;
          const on = bool(wanted[key]);
          const found = await tx.workspace_modules.findUnique({ where: { workspace_id_module_id: { workspace_id: wsId, module_id: module.id } } });
          if (on && !found) await tx.workspace_modules.create({ data: { workspace_id: wsId, module_id: module.id, enabled_at: new Date(), enabled_by: uid } });
          if (!on && found) await tx.workspace_modules.delete({ where: { id: found.id } });
        }
      }
      return;
    }
    case 'members': {
      if (remove) return;
      const userId = numericId(rid) ?? numericId(data.id);
      if (userId) {
        await tx.users.update({
          where: { id: userId },
          data: {
            name: str(data.name) || undefined,
            phone: data.phone !== undefined ? (str(data.phone) ?? null) : undefined,
            title: data.title !== undefined ? (str(data.title) ?? null) : undefined,
            ...(data.avatarUrl !== undefined ? { avatar_url: str(data.avatarUrl) } : {}),
          },
        });
      } else {
        const found = await tx.member_snapshots.findUnique({ where: { workspace_id_rid: { workspace_id: wsId, rid } } });
        const vals = {
          workspace_id: wsId, rid, name: str(data.name) || 'Anggota', email: str(data.email),
          role: str(data.role) || 'member', phone: str(data.phone), title: str(data.title),
          color: str(data.color), avatar_url: str(data.avatarUrl),
        };
        if (found) await tx.member_snapshots.update({ where: { id: found.id }, data: vals });
        else await tx.member_snapshots.create({ data: vals });
      }
      return;
    }
    case 'spaces': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.spaces.deleteMany({ where }); return; }
      const found = await tx.spaces.findFirst({ where });
      const vals = { workspace_id: wsId, rid, name: str(data.name) || 'Space', description: str(data.description) };
      if (found) await tx.spaces.update({ where: { id: found.id }, data: vals });
      else await tx.spaces.create({ data: vals });
      return;
    }
    case 'projects': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.projects.deleteMany({ where }); return; }
      const found = await tx.projects.findFirst({ where });
      const spaceId = data.spaceId !== undefined
        ? ((await resolveRid(tx, 'space', data.spaceId)) ?? (str(data.spaceId) ? found?.space_id ?? null : null))
        : found?.space_id ?? null;
      const vals = {
        workspace_id: wsId, rid, space_id: spaceId,
        name: str(data.name) || found?.name || 'Proyek',
        short_name: data.shortName !== undefined ? str(data.shortName) : found?.short_name ?? null,
        ticket_key: data.key !== undefined ? ticketKey(data.key) : found?.ticket_key ?? null,
        description: data.description !== undefined ? str(data.description) : found?.description ?? null,
        status: data.status !== undefined ? projectStatus(data.status) : found?.status ?? 'active',
        start_date: data.startDate !== undefined ? isoDate(data.startDate) : found?.start_date ?? null,
        due_date: data.dueDate !== undefined ? isoDate(data.dueDate) : found?.due_date ?? null,
        budget: data.budget !== undefined ? money(data.budget) : found ? money(found.budget) : 0,
        docs_content: data.docsContent !== undefined ? str(data.docsContent) : found?.docs_content ?? null,
        client_id: data.clientId !== undefined ? str(data.clientId) : found?.client_id ?? null,
        portal_token: data.portalToken !== undefined ? str(data.portalToken) : found?.portal_token ?? null,
        client_portal_enabled: data.clientPortalEnabled !== undefined ? bool(data.clientPortalEnabled) : found?.client_portal_enabled ?? false,
      };
      const row = found ? await tx.projects.update({ where: { id: found.id }, data: vals }) : await tx.projects.create({ data: vals });
      if (!found) {
        // Proyek baru selalu mulai dari tampilan papan; tampilan terakhir disimpan di project_views.
        await tx.project_views.create({ data: { project_id: row.id, type: 'kanban', position: 0 } }).catch(() => undefined);
      }
      if (data.memberIds !== undefined) await syncProjectMembers(tx, row.id, data.memberIds);
      return;
    }
    case 'tasks': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.tasks.deleteMany({ where }); return; }
      const found = await tx.tasks.findFirst({ where });
      const projectId = (await resolveRid(tx, 'project', data.projectId)) ?? found?.project_id ?? null;
      const assignee = await resolveUser(data.assigneeId);
      const creator = await resolveUser(data.createdBy);
      const vals: any = {
        workspace_id: wsId, rid, project_id: projectId,
        title: str(data.title) || 'Tugas', description: str(data.description),
        status: str(data.status) || 'todo', priority: taskPriority(data.priority),
        assignee_id: assignee, due_date: isoDate(data.dueDate), start_date: isoDate(data.startDate),
        position: num(data.position) ?? 0, num: num(data.num), label: str(data.label),
        estimated_hours: num(data.estimatedHours), is_milestone: bool(data.isMilestone),
        created_by: creator ?? found?.created_by ?? uid, parent_task_id: null,
        completed_at: isoTime(data.completedAt) ? new Date(isoTime(data.completedAt)!) : null,
      };
      const row = found ? await tx.tasks.update({ where: { id: found.id }, data: vals }) : await tx.tasks.create({ data: vals });
      await syncTaskLabelPivot(tx, wsId, row.id, vals.label);
      // watchers
      await tx.task_watchers.deleteMany({ where: { task_id: row.id } });
      for (const w of arr(data.watcherIds)) {
        const wid = numericId(w);
        if (wid) await tx.task_watchers.create({ data: { task_id: row.id, user_id: wid } }).catch(() => undefined);
      }
      // dependencies
      await tx.task_dependencies.deleteMany({ where: { task_id: row.id } });
      for (const d of arr(data.dependencies)) {
        const dep = await resolveRid(tx, 'task', d);
        if (dep && dep !== row.id) await tx.task_dependencies.create({ data: { task_id: row.id, depends_on_task_id: dep } }).catch(() => undefined);
      }
      // subtasks as child task rows
      await syncSubtasks(tx, wsId, row, data.subtasks, projectId);
      if (data.attachments !== undefined) await syncTaskAttachments(tx, wsId, row.id, data.attachments);
      return;
    }
    case 'comments': {
      const where = { rid, workspace_id: wsId };
      if (remove) { await tx.task_comments.deleteMany({ where }); return; }
      const found = await tx.task_comments.findFirst({ where });
      const taskId = (await resolveRid(tx, 'task', data.taskId)) ?? found?.task_id ?? null;
      const authorId = (await resolveUser(data.userId)) ?? uid ?? 0n;
      const vals = { workspace_id: wsId, task_id: taskId, user_id: authorId, body: str(data.content) ?? '', rid };
      const row = found ? await tx.task_comments.update({ where: { id: found.id }, data: vals }) : await tx.task_comments.create({ data: vals });
      // Mention dicatat relasional mengikuti aturan yang sama seperti frontend (@namaDepan).
      await tx.comment_mentions.deleteMany({ where: { comment_id: row.id } });
      const bodyText = vals.body;
      if (bodyText.includes('@')) {
        const members = await tx.workspace_members.findMany({
          where: { workspace_id: wsId },
          select: { user_id: true, user: { select: { name: true } } },
        });
        const lower = bodyText.toLowerCase();
        const ids = members
          .filter((m) => m.user_id !== authorId && lower.includes('@' + m.user.name.trim().split(/\s+/)[0].toLowerCase()))
          .map((m) => m.user_id);
        if (ids.length) {
          await tx.comment_mentions.createMany({
            data: ids.map((user_id) => ({ comment_id: row.id, mentioned_user_id: user_id })),
            skipDuplicates: true,
          }).catch(() => undefined);
        }
      }
      return;
    }
    case 'activities': {
      if (remove) return;
      // Activities are audit logs; keep id stable if numeric.
      const aid = /^\d+$/.test(rid) ? BigInt(rid) : null;
      const vals: any = {
        workspace_id: wsId, actor_id: await resolveUser(data.userId), action: str(data.text) ?? 'aktivitas',
        object_type: str(data.taskId) ? 'task' : str(data.projectId) ? 'project' : null,
        object_id: null, task_rid: str(data.taskId), project_rid: str(data.projectId),
        created_at: date(data.createdAt) ?? new Date(),
      };
      if (aid) {
        const found = await tx.audit_logs.findUnique({ where: { id: aid } });
        if (found) { await tx.audit_logs.update({ where: { id: aid }, data: vals }); return; }
      }
      await tx.audit_logs.create({ data: vals });
      return;
    }
    case 'notifications': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.notifications.deleteMany({ where }); return; }
      const found = await tx.notifications.findFirst({ where });
      const taskRid = str(data.taskId);
      const vals: any = {
        workspace_id: wsId, user_id: (await resolveUser(data.userId)) ?? uid ?? 0n,
        actor_id: numericId(data.actorId), type: str(data.kind) ?? 'status',
        object_type: taskRid ? 'task' : null, object_id: await resolveRid(tx, 'task', taskRid),
        task_rid: taskRid, message: str(data.text) ?? '', read_at: bool(data.read) ? new Date() : null,
        rid, created_at: date(data.createdAt) ?? new Date(),
      };
      if (found) await tx.notifications.update({ where: { id: found.id }, data: vals });
      else await tx.notifications.create({ data: vals });
      return;
    }
    case 'timeEntries': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.time_entries.deleteMany({ where }); return; }
      const found = await tx.time_entries.findFirst({ where });
      const started = date(`${str(data.date) ?? new Date().toISOString().slice(0, 10)}T00:00:00Z`) ?? new Date();
      const vals = {
        workspace_id: wsId, rid, task_id: await resolveRid(tx, 'task', data.taskId),
        project_id: await resolveRid(tx, 'project', data.projectId), user_id: (await resolveUser(data.userId)) ?? uid ?? 0n,
        started_at: started, duration_seconds: num(data.durationSeconds) ?? 0, note: str(data.note),
        billable: bool(data.isBillable), task_title_snapshot: str(data.taskTitle),
      };
      if (found) await tx.time_entries.update({ where: { id: found.id }, data: vals });
      else await tx.time_entries.create({ data: vals });
      return;
    }
    case 'clients': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.clients.deleteMany({ where }); return; }
      const found = await tx.clients.findFirst({ where });
      const vals = { workspace_id: wsId, rid, company_name: str(data.company) || 'Klien', contact_name: str(data.contact), email: str(data.email), phone: str(data.phone), status: clientStatus(data.status), created_by: uid };
      if (found) await tx.clients.update({ where: { id: found.id }, data: vals });
      else await tx.clients.create({ data: vals });
      return;
    }
    case 'deals': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.deals.deleteMany({ where }); return; }
      const found = await tx.deals.findFirst({ where });
      const clientId = (await resolveRid(tx, 'client', data.clientId)) ?? found?.client_id ?? null;
      const stage = str(data.stage) || 'prospect';
      const status = stage === 'won' ? 'won' : stage === 'lost' ? 'lost' : 'open';
      const vals = {
        workspace_id: wsId, rid, client_id: clientId, title: str(data.need) || 'Deal', stage,
        value: money(data.value), status: status as any, next_action: str(data.nextAction),
        urgent: bool(data.urgent), closed_at: isoTime(data.closedAt) ? new Date(isoTime(data.closedAt)!) : null, owner_id: uid,
      };
      if (found) await tx.deals.update({ where: { id: found.id }, data: vals });
      else await tx.deals.create({ data: vals });
      return;
    }
    case 'invoices': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.invoices.deleteMany({ where }); return; }
      const found = await tx.invoices.findFirst({ where });
      const clientId = (await resolveRid(tx, 'client', data.clientId)) ?? found?.client_id ?? null;
      const items = arr(data.items).map(asObj);
      const subtotal = money(items.reduce((s, i) => s + dec(i.amount), 0));
      const taxRate = num(data.taxRate) ?? 0;
      const tax = money(Math.round(subtotal * taxRate) / 100);
      const billTo = asObj(data.billTo);
      const vals = {
        workspace_id: wsId, rid, client_id: clientId, number: str(data.number) || `INV-${rid}`,
        issue_date: str(data.issueDate) || new Date().toISOString().slice(0, 10),
        due_date: str(data.dueDate) || new Date().toISOString().slice(0, 10),
        status: invoiceStatus(data.status), subtotal, tax,
        total: money(subtotal + tax), notes: str(data.note),
        paid_at: isoTime(data.paidAt) ? new Date(isoTime(data.paidAt)!) : null, created_by: uid,
        project_id: await resolveRid(tx, 'project', data.projectId),
        tax_rate: num(data.taxRate), voided_at: isoTime(data.voidAt) ? new Date(isoTime(data.voidAt)!) : null,
        bill_to_company: str(billTo.company), bill_to_contact: str(billTo.contact),
        payment_method: str(data.paymentMethod), payment_ref: str(data.paymentRef),
      };
      const row = found ? await tx.invoices.update({ where: { id: found.id }, data: vals }) : await tx.invoices.create({ data: vals });
      await tx.invoice_items.deleteMany({ where: { invoice_id: row.id } });
      for (const it of items) {
        await tx.invoice_items.create({ data: { invoice_id: row.id, description: str(it.description) ?? 'Item', qty: money(num(it.qty) ?? 1, 1), unit_price: money(num(it.price) ?? dec(it.amount)), amount: money(it.amount) } });
      }
      return;
    }
    case 'expenses': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.expenses.deleteMany({ where }); return; }
      const found = await tx.expenses.findFirst({ where });
      const vals = {
        workspace_id: wsId, rid, project_id: await resolveRid(tx, 'project', data.projectId),
        category: str(data.category) || 'lainnya', amount: money(data.amount),
        date: str(data.date) || new Date().toISOString().slice(0, 10), note: str(data.title), created_by: uid,
      };
      if (found) await tx.expenses.update({ where: { id: found.id }, data: vals });
      else await tx.expenses.create({ data: vals });
      return;
    }
    case 'attendances': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.attendances.deleteMany({ where }); return; }
      const found = await tx.attendances.findFirst({ where });
      const vals = {
        workspace_id: wsId, rid, user_id: (await resolveUser(data.userId)) ?? uid ?? 0n,
        date: str(data.date) || new Date().toISOString().slice(0, 10), check_in: str(data.checkIn) || '--:--',
        check_out: str(data.checkOut), status: str(data.status) || 'hadir', location: str(data.location),
      };
      if (found) await tx.attendances.update({ where: { id: found.id }, data: vals });
      else await tx.attendances.create({ data: vals });
      return;
    }
    case 'leaves': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.leave_requests.deleteMany({ where }); return; }
      const found = await tx.leave_requests.findFirst({ where });
      const userId = (await resolveUser(data.userId)) ?? uid ?? 0n;
      let employee = await tx.employees.findFirst({ where: { workspace_id: wsId, user_id: userId } });
      if (!employee) {
        const empUser = userId ? await tx.users.findUnique({ where: { id: userId }, select: { name: true } }) : null;
        employee = await tx.employees.create({ data: { workspace_id: wsId, user_id: userId, name: empUser?.name?.slice(0, 150) || `Karyawan ${userId}` } });
      }
      const vals = {
        workspace_id: wsId, rid, employee_id: employee.id, user_id: userId,
        type: str(data.type) || 'tahunan', start_date: str(data.startDate) || new Date().toISOString().slice(0, 10),
        end_date: str(data.endDate) || str(data.startDate) || new Date().toISOString().slice(0, 10),
        reason: str(data.reason), status: (str(data.status) as any) ?? 'pending',
      };
      if (found) await tx.leave_requests.update({ where: { id: found.id }, data: vals });
      else await tx.leave_requests.create({ data: vals });
      return;
    }
    case 'automations': {
      const where = { workspace_id: wsId, rid };
      if (remove) { await tx.automation_rules.deleteMany({ where }); return; }
      const found = await tx.automation_rules.findFirst({ where });
      const vals = {
        workspace_id: wsId, rid, name: str(data.name), trigger_type: str(data.trigger) || 'status_changed',
        action_json: JSON.stringify({ action: str(data.action), value: str(data.triggerValue) }),
        is_active: bool(data.isActive), run_count: num(data.runCount) ?? 0, created_by: uid,
      };
      if (found) await tx.automation_rules.update({ where: { id: found.id }, data: vals });
      else await tx.automation_rules.create({ data: vals });
      return;
    }
    default:
      return;
  }
}

export async function activeProjects(wsId: bigint): Promise<Map<string, Obj>> {
  const rows = await prisma.projects.findMany({ where: { workspace_id: wsId }, select: { rid: true, status: true } });
  const map = new Map<string, Obj>();
  for (const r of rows) {
    if (!r.rid) continue;
    map.set(r.rid, { id: r.rid, status: r.status });
  }
  return map;
}

export async function domainCount(wsId: bigint): Promise<number> {
  const [spaces, projects, tasks, comments, notifications, timeEntries, clients, deals, invoices, expenses, attendances, leaves, automations, activities] = await Promise.all([
    prisma.spaces.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.projects.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.tasks.count({ where: { workspace_id: wsId, parent_task_id: null, deleted_at: null } }),
    prisma.task_comments.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.notifications.count({ where: { workspace_id: wsId } }),
    prisma.time_entries.count({ where: { workspace_id: wsId } }),
    prisma.clients.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.deals.count({ where: { workspace_id: wsId } }),
    prisma.invoices.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.expenses.count({ where: { workspace_id: wsId } }),
    prisma.attendances.count({ where: { workspace_id: wsId } }),
    prisma.leave_requests.count({ where: { workspace_id: wsId } }),
    prisma.automation_rules.count({ where: { workspace_id: wsId } }),
    prisma.audit_logs.count({ where: { workspace_id: wsId } }),
  ]);
  return spaces + projects + tasks + comments + notifications + timeEntries + clients + deals + invoices + expenses + attendances + leaves + automations + activities;
}

export async function planContext(wsId: bigint) {
  const ws = await prisma.workspaces.findUnique({ where: { id: wsId }, select: { plan: { select: { code: true } }, plan_until: true } });
  const raw = ws?.plan.code ?? 'free';
  const plan: Plan = effectivePlan({ plan: (raw === 'business' ? 'bisnis' : raw === 'free' ? 'gratis' : raw) as any, plan_until: ws?.plan_until ?? null });
  return { plan, until: ws?.plan_until ?? null };
}

export { PLAN_LABEL };
