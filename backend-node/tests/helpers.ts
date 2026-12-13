import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { prisma } from '../src/db';
import { createApp } from '../src/app';
import { resetPlanConfig } from '../src/services/planConfig';
import { resetRateLimiters } from '../src/rateLimit';
import { ensureDefaults } from '../src/services/catalog';
import { primaryMembership } from '../src/services/membership';
import { findByRidAny } from '../src/store/translate';

export { findByRidAny };

export const PASSWORD = 'rahasia123';
export const app = createApp();

function assertTestDatabase() {
  const name = new URL(process.env.DATABASE_URL || 'mysql://x/none').pathname;
  if (!name.endsWith('_test')) throw new Error(`Bukan database tes: ${name}`);
}

const TABLES = [
  'audit_logs', 'webhook_deliveries', 'webhook_endpoints', 'integration_logs', 'plan_price_history',
  'payment_bank_accounts', 'payment_proofs', 'billing_orders', 'payment_settings', 'workspace_modules',
  'plan_modules', 'modules', 'plans', 'comment_mentions', 'task_label_pivot', 'task_watchers',
  'task_dependencies', 'task_labels', 'invoice_items', 'invoice_reminders', 'invoices', 'expenses',
  'budgets', 'company_profiles', 'leave_requests', 'employees', 'attendances', 'time_entries',
  'workspace_rates', 'clients', 'deals', 'task_comments', 'task_attachments', 'tasks', 'project_views',
  'project_members', 'projects', 'project_templates', 'spaces', 'automation_runs', 'automation_rules',
  'notifications', 'workspace_invitations', 'member_snapshots', 'personal_access_tokens', 'workspace_members', 'users',
  'password_reset_tokens', 'workspaces', 'system_settings',
];

export async function resetDb() {
  assertTestDatabase();
  const proofs = await prisma.payment_proofs.findMany({ where: { file_path: { not: null } }, select: { file_path: true } }).catch(() => []);
  for (const p of proofs) fs.rmSync(path.join(__dirname, '../uploads/proofs', path.basename(p.file_path)), { force: true });

  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of TABLES) await prisma.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``);
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');

  await ensureDefaults();
  resetPlanConfig();
  await resetRateLimiters();
}

let defaultPlan: 'gratis' | 'pro' | 'bisnis' | 'enterprise' = 'gratis';
export const useDefaultPlan = (p: typeof defaultPlan) => { defaultPlan = p; };

export async function setPlan(workspaceId: number, plan: typeof defaultPlan, days = 30) {
  const code = plan === 'gratis' ? 'free' : plan === 'bisnis' ? 'business' : plan;
  const row = await prisma.plans.findUnique({ where: { code: code as any }, select: { id: true } });
  if (!row) return;
  await prisma.workspaces.update({
    where: { id: BigInt(workspaceId) },
    data: { plan_id: row.id, plan_until: plan === 'gratis' ? null : new Date(Date.now() + days * 864e5) },
  });
}

/** Ambil kode paket UI saat ini dari database (untuk test). */
export async function planOfWorkspace(workspaceId: number): Promise<string> {
  const ws = await prisma.workspaces.findUnique({ where: { id: BigInt(workspaceId) }, select: { plan: { select: { code: true } }, plan_until: true } });
  if (!ws) return 'gratis';
  const expired = ws.plan_until && ws.plan_until.getTime() <= Date.now();
  const code = expired ? 'free' : ws.plan.code;
  return code === 'business' ? 'bisnis' : code === 'free' ? 'gratis' : code;
}

export interface Account { token: string; id: number; me: string; workspaceId: number; role: string }

let seq = 0;
export async function signUp(name = 'Sari', opts: { email?: string; invite?: string } = {}): Promise<Account> {
  const email = opts.email ?? `${name.toLowerCase().replace(/\W/g, '')}${Date.now()}${seq++}@test.id`;
  const res = await request(app).post('/api/auth/register').send({ name, email, password: PASSWORD, invite: opts.invite });
  if (res.status !== 201 && res.status !== 200) throw new Error(`register gagal: ${res.status} ${JSON.stringify(res.body)}`);
  const u = res.body.user;
  if (!opts.invite && defaultPlan !== 'gratis') await setPlan(u.workspace_id, defaultPlan);
  return { token: res.body.token, id: u.id, me: `u${u.id}`, workspaceId: u.workspace_id, role: u.role };
}

export const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
export const push = (token: string, changes: unknown) => request(app).post('/api/sync').set(auth(token)).send({ changes });
export const pull = (token: string) => request(app).get('/api/sync').set(auth(token));

export async function team(memberRole: 'member' | 'admin' = 'member') {
  const owner = await signUp('Pemilik');
  const email = `anggota${Date.now()}${seq++}@test.id`;
  const inv = await request(app).post('/api/invites').set(auth(owner.token)).send({ email, role: memberRole });
  if (inv.status !== 201) throw new Error(`undangan gagal: ${inv.status} ${JSON.stringify(inv.body)}`);
  const member = await signUp('Anggota', { email, invite: inv.body.token });
  // Proyek tim bersama (p1): anggota hanya bisa membuka proyek yang mencantumkan dirinya.
  const r = await push(owner.token, [{ c: 'projects', id: 'p1', data: { id: 'p1', name: 'Proyek Tim', status: 'active', memberIds: [owner.me, member.me] } }]);
  if (r.status !== 200) throw new Error(`proyek tim gagal: ${r.status}`);
  return { owner, member };
}

export const task = (id: string, title = 'Tugas', extra: Record<string, unknown> = {}) => ({ c: 'tasks', id, data: { id, title, projectId: 'p1', ...extra } });

/** Peran user di database (sekarang di workspace_members). */
export async function roleOf(userId: number): Promise<string | null> {
  const m = await prisma.workspace_members.findFirst({ where: { user_id: BigInt(userId) }, select: { role: true } });
  return m?.role ?? null;
}

/** Workspace aktif user (sekarang dari membership). */
export async function workspaceOf(userId: number): Promise<number | null> {
  const m = await primaryMembership(BigInt(userId));
  return m ? Number(m.workspace_id) : null;
}

/** Set peran user di database (untuk test). */
export async function setRole(userId: number, role: 'owner' | 'admin' | 'member' | 'superadmin') {
  if (role === 'superadmin') {
    await prisma.users.update({ where: { id: BigInt(userId) }, data: { is_superadmin: true } });
    return;
  }
  const m = await prisma.workspace_members.findFirst({ where: { user_id: BigInt(userId) }, select: { id: true } });
  if (m) await prisma.workspace_members.update({ where: { id: m.id }, data: { role } });
}
