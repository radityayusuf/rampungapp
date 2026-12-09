import { Response } from 'express';
import { prisma } from '../db';
import { LIMITS, PLAN_LABEL, Plan, atLeast, effectivePlan, isActiveProject, sanitizeModules } from './plans';
import { activeProjects } from '../store/translate';

const uiPlan = (code: string): Plan => {
  if (code === 'pro') return 'pro';
  if (code === 'business') return 'bisnis';
  if (code === 'enterprise') return 'enterprise';
  return 'gratis';
};

/** Ubah baris workspaces (relasi plan) menjadi kode paket UI yang efektif. */
export function planCodeOf(ws: { plan: { code: string }; plan_until: Date | null }): Plan {
  const stored = uiPlan(ws.plan.code);
  return effectivePlan({ plan: stored, plan_until: ws.plan_until });
}

export async function planOf(wsId: bigint): Promise<{ plan: Plan; stored: string; until: Date | null; trialUsed: boolean }> {
  const ws = await prisma.workspaces.findUnique({
    where: { id: wsId },
    select: {
      plan: { select: { code: true } },
      plan_until: true,
      trial_used_at: true,
    },
  });
  if (!ws) return { plan: 'gratis', stored: 'gratis', until: null, trialUsed: false };
  const stored = uiPlan(ws.plan.code);
  const plan = effectivePlan({ plan: stored, plan_until: ws.plan_until });
  return { plan, stored, until: ws.plan_until, trialUsed: !!ws.trial_used_at };
}

/** Kirim 402 bila paket belum mencukupi. Mengembalikan true bila boleh lanjut. */
export async function requirePlan(res: Response, wsId: bigint, min: Plan, feature: string): Promise<boolean> {
  const { plan } = await planOf(wsId);
  if (atLeast(plan, min)) return true;
  res.status(402).json({ message: `${feature} tersedia mulai paket ${PLAN_LABEL[min]}. Paket Anda saat ini: ${PLAN_LABEL[plan]}.`, plan, requiredPlan: min });
  return false;
}

/** Data paket yang disisipkan ke catatan "workspace" agar klien selalu melihat nilai dari server. */
export function stampWorkspaceRecord(data: Record<string, unknown>, p: { plan: Plan; until: Date | null }) {
  return {
    ...data,
    plan: p.plan,
    planUntil: p.plan === 'gratis' ? null : p.until?.toISOString() ?? null,
    enabledModules: sanitizeModules(p.plan, data.enabledModules),
  };
}

export async function memberCount(wsId: bigint) {
  return prisma.workspace_members.count({ where: { workspace_id: wsId } });
}

/** null bila boleh; pesan galat bila batas anggota paket terlampaui oleh `adding` orang lagi. */
export async function memberLimitError(wsId: bigint, adding: number, includePendingInvites: boolean, excludeEmail?: string): Promise<string | null> {
  const { plan } = await planOf(wsId);
  const max = LIMITS[plan].members;
  if (max === null) return null;
  const members = await memberCount(wsId);
  const pending = includePendingInvites
    ? await prisma.invites.count({
        where: {
          workspace_id: wsId,
          accepted_at: null,
          expires_at: { gt: new Date() },
          ...(excludeEmail ? { NOT: { email: excludeEmail } } : {}),
        },
      })
    : 0;
  return members + pending + adding > max
    ? `Paket ${PLAN_LABEL[plan]} maksimal ${max} anggota (termasuk undangan yang belum diterima). Tingkatkan paket untuk menambah anggota.`
    : null;
}

export async function activeProjectCount(wsId: bigint) {
  return activeProjects(wsId);
}

export { isActiveProject };
