import { prisma } from '../db';
import { effectivePlan, PLAN_RUNTIME, type Plan } from './plans';

export const BUSINESS_MODULE_CODES = ['time_tracking', 'crm', 'finance', 'hr'] as const;
export type BusinessModuleCode = (typeof BUSINESS_MODULE_CODES)[number];

type Db = Pick<typeof prisma, 'modules' | 'workspace_modules'>;

export function allowedBusinessModuleCodes(plan: Plan): BusinessModuleCode[] {
  if (plan === 'gratis') return [];
  if (plan === 'pro') {
    const n = Math.max(0, Math.min(PLAN_RUNTIME.proBusinessModules, BUSINESS_MODULE_CODES.length));
    return [...BUSINESS_MODULE_CODES].slice(0, n);
  }
  return [...BUSINESS_MODULE_CODES];
}

function uiPlanCodeToPlan(code: string): Plan {
  if (code === 'business') return 'bisnis';
  if (code === 'free') return 'gratis';
  if (code === 'pro') return 'pro';
  if (code === 'enterprise') return 'enterprise';
  return 'gratis';
}

/**
 * Pastikan modul bisnis sesuai paket: Pro hanya boleh memakai modul bisnis maksimal PLAN_RUNTIME.proBusinessModules,
 * Bisnis/Enterprise semua modul bisnis. Dipakai saat paket berubah (trial/bayar/set paket) dan untuk membaiki workspace
 * yang sudah berbayar tetapi belum punya baris modul (mis. workspace yang di-upgrade lewat admin).
 */
export async function ensurePlanModules(db: Db, workspaceId: bigint, plan: Plan): Promise<void> {
  if (plan === 'gratis') {
    // Gratis tidak punya modul bisnis: bersihkan baris yang tersisa (mis. downgrade dari Bisnis/Pro).
    const existingRows = await db.workspace_modules.findMany({
      where: { workspace_id: workspaceId },
      select: { id: true },
    });
    if (existingRows.length) {
      await db.workspace_modules.deleteMany({ where: { id: { in: existingRows.map((r) => r.id) } } });
    }
    return;
  }
  const allowed = allowedBusinessModuleCodes(plan);
  if (!allowed.length) return;

  const moduleRows = await db.modules.findMany({
    where: { code: { in: [...BUSINESS_MODULE_CODES] } },
    select: { id: true, code: true },
  });
  const idByCode = new Map<string, bigint>();
  for (const m of moduleRows) idByCode.set(m.code as string, m.id);

  const rows = await db.workspace_modules.findMany({
    where: { workspace_id: workspaceId },
    select: { id: true, module_id: true, module: { select: { code: true } } },
  });
  const existingCodes = rows.map((r) => r.module.code as string);
  const existingSet = new Set(existingCodes);

  let desired: BusinessModuleCode[];
  if (plan === 'pro') {
    // Pertahankan pilihan user jika sudah ada; jika belum, pakai modul pertama sesuai konfigurasi Pro.
    const existingAllowed = allowed.filter((c) => existingSet.has(c));
    desired = existingAllowed.slice(0, allowed.length);
    if (!desired.length) desired = [...allowed];
    const keepIds = new Set(desired.map((c) => idByCode.get(c)).filter((id): id is bigint => id !== undefined));
    const removeRows = rows.filter((r) => !keepIds.has(r.module_id));
    if (removeRows.length) {
      await db.workspace_modules.deleteMany({
        where: { id: { in: removeRows.map((r) => r.id) } },
      });
    }
  } else {
    desired = [...allowed];
  }

  const missing = desired.filter((c) => !existingSet.has(c));
  if (missing.length) {
    const data = missing.map((c) => {
      const id = idByCode.get(c);
      if (id === undefined) return null;
      return { workspace_id: workspaceId, module_id: id, enabled_at: new Date() };
    }).filter((x): x is { workspace_id: bigint; module_id: bigint; enabled_at: Date } => x !== null);
    if (data.length) {
      await db.workspace_modules.createMany({ data, skipDuplicates: true });
    }
  }
}

/** Perbaiki workspace yang sudah berbayar (plan aktif) tetapi belum punya baris modul. */
export async function repairPaidWorkspaceModules(): Promise<void> {
  const rows = await prisma.workspaces.findMany({
    where: { modules: { none: {} } },
    select: { id: true, plan: { select: { code: true } }, plan_until: true },
  });
  for (const row of rows) {
    const plan = effectivePlan({ plan: uiPlanCodeToPlan(row.plan.code), plan_until: row.plan_until });
    if (plan === 'gratis') continue;
    await ensurePlanModules(prisma, row.id, plan);
  }
}
