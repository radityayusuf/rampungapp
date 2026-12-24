import { prisma } from '../db';
import type { Prisma } from '@prisma/client';
import { ensurePermissionsCatalog, ensureWorkspaceRoles } from './authz';

export const DEFAULT_PLANS: Array<{
  code: 'free' | 'pro' | 'business' | 'enterprise';
  name: string;
  price_monthly: number;
  price_yearly: number;
  max_members: number | null;
  max_active_projects: number | null;
  storage_bytes: bigint | null;
  max_modules: number;
  trial_days: number;
  pro_modules: number;
  features: string[];
}> = [
  {
    code: 'free', name: 'Gratis', price_monthly: 0, price_yearly: 0,
    max_members: 5, max_active_projects: 3, storage_bytes: BigInt(1024 ** 3),
    max_modules: 0, trial_days: 14, pro_modules: 0,
    features: ['Board, List, dan Kalender', '3 proyek aktif', 'Komentar dan @mention', 'Penyimpanan 1 GB'],
  },
  {
    code: 'pro', name: 'Pro', price_monthly: 149000, price_yearly: 149000 * 10,
    max_members: 10, max_active_projects: null, storage_bytes: null,
    max_modules: 1, trial_days: 0, pro_modules: 1,
    features: ['Proyek tanpa batas', 'Timeline/Gantt dan dependensi', 'Otomasi', '1 modul bisnis pilihan'],
  },
  {
    code: 'business', name: 'Bisnis', price_monthly: 349000, price_yearly: 349000 * 10,
    max_members: 30, max_active_projects: null, storage_bytes: null,
    max_modules: 4, trial_days: 0, pro_modules: 4,
    features: ['Semua modul bisnis', 'Portal klien', 'Integrasi WhatsApp & otomasi', 'Invoice dan pelunasan klien'],
  },
  {
    code: 'enterprise', name: 'Enterprise', price_monthly: 0, price_yearly: 0,
    max_members: null, max_active_projects: null, storage_bytes: null,
    max_modules: 4, trial_days: 0, pro_modules: 4,
    features: ['Semua fitur Bisnis', 'Harga dan kontrak khusus', 'Bantuan instalasi di server sendiri', 'Pendampingan onboarding tim'],
  },
];

export const DEFAULT_MODULES = [
  { code: 'time_tracking' as const, name: 'Time Tracking', description: 'Timer, catatan waktu, dan tarif per jam' },
  { code: 'crm' as const, name: 'CRM', description: 'Klien dan pipeline deal' },
  { code: 'finance' as const, name: 'Keuangan', description: 'Invoice, pengeluaran, dan anggaran' },
  { code: 'hr' as const, name: 'SDM', description: 'Karyawan, absensi, dan cuti' },
];

export const LABELS = ['Ide', 'Dikerjakan', 'Review', 'Rampung', 'Desain', 'Bug'];
export const PROJECT_VIEWS = ['kanban', 'list', 'calendar', 'timeline', 'table', 'docs'] as const;

/** Pastikan tabel paket/modul berisi data bawaan. Aman dipanggil berkali-kali (hemat query). */
export async function ensureDefaults(): Promise<void> {
  await ensurePermissionsCatalog();
  const [existingPlans, existingModules, existingSettings] = await Promise.all([
    prisma.plans.findMany({ select: { id: true, code: true } }),
    prisma.modules.findMany({ select: { id: true, code: true } }),
    prisma.payment_settings.findUnique({ where: { id: 1 }, select: { id: true } }),
  ]);
  const planCodes = new Set(existingPlans.map((p) => p.code as string));
  const missingPlans = DEFAULT_PLANS.filter((p) => !planCodes.has(p.code));
  if (missingPlans.length) {
    await prisma.plans.createMany({
      data: missingPlans.map((p) => ({
        code: p.code, name: p.name,
        price_monthly: p.price_monthly, price_yearly: p.price_yearly,
        max_members: p.max_members, max_active_projects: p.max_active_projects,
        storage_bytes: p.storage_bytes, max_modules: p.max_modules,
        trial_days: p.trial_days, pro_modules: p.pro_modules,
        features_json: JSON.stringify(p.features), is_active: true,
      })),
    });
  }
  const moduleCodes = new Set(existingModules.map((m) => m.code as string));
  const missingModules = DEFAULT_MODULES.filter((m) => !moduleCodes.has(m.code));
  if (missingModules.length) {
    await prisma.modules.createMany({ data: missingModules.map((m) => ({ ...m, is_active: true })) });
  }
  const plans = missingPlans.length ? await prisma.plans.findMany({ select: { id: true, code: true } }) : existingPlans;
  const modules = missingModules.length ? await prisma.modules.findMany({ select: { id: true, code: true } }) : existingModules;
  if (missingPlans.length || missingModules.length) {
    const existingPairs = await prisma.plan_modules.findMany({ select: { plan_id: true, module_id: true } });
    const pairSet = new Set(existingPairs.map((p) => `${p.plan_id}:${p.module_id}`));
    const rows: Array<{ plan_id: bigint; module_id: bigint }> = [];
    for (const p of plans) {
      const allowed = p.code === 'free' ? [] : modules;
      for (const m of allowed) {
        const key = `${p.id}:${m.id}`;
        if (!pairSet.has(key)) rows.push({ plan_id: p.id, module_id: m.id });
      }
    }
    if (rows.length) await prisma.plan_modules.createMany({ data: rows, skipDuplicates: true });
  }
  if (!existingSettings) {
    await prisma.payment_settings.create({ data: { id: 1, merchant_name: '', instructions: '', unique_code_enabled: true } });
  }
}

export async function planIdFor(code: 'free' | 'pro' | 'business' | 'enterprise'): Promise<bigint> {
  const plan = await prisma.plans.findUnique({ where: { code }, select: { id: true } });
  if (plan) return plan.id;
  await ensureDefaults();
  const again = await prisma.plans.findUnique({ where: { code }, select: { id: true } });
  if (!again) throw new Error(`Paket ${code} tidak ditemukan`);
  return again.id;
}

/** Buat workspace baru lengkap dengan plan Gratis, slug, pemilik, dan space awal. */
export async function createWorkspace(
  tx: Prisma.TransactionClient,
  name: string,
  ownerId: bigint,
  role: 'owner' | 'admin' | 'member' = 'owner',
): Promise<{ id: bigint; slug: string }> {
  const planId = await planIdFor('free');
  const slug = `${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 100) || 'workspace'}-${Math.random().toString(36).slice(2, 8)}`;
  const ws = await tx.workspaces.create({
    data: { name, slug, owner_id: ownerId, plan_id: planId, rev: 0 },
  });
  const roles = await ensureWorkspaceRoles(tx, ws.id);
  await tx.workspace_members.create({
    data: {
      workspace_id: ws.id, user_id: ownerId, role,
      role_id: roles.get(role) ?? null,
      joined_at: new Date(),
    },
  });
  await tx.task_labels.createMany({
    data: LABELS.map((label) => ({ workspace_id: ws.id, name: label, color: '#0F9D8A' })),
    skipDuplicates: true,
  });
  return { id: ws.id, slug: ws.slug };
}
