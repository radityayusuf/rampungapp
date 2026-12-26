import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db';
import { allowedBusinessModuleCodes, ensurePlanModules, repairPaidWorkspaceModules } from '../src/services/workspaceModules';
import { resetDb, setPlan, signUp } from './helpers';

const moduleCodes = async (workspaceId: number) => {
  const rows = await prisma.workspace_modules.findMany({
    where: { workspace_id: BigInt(workspaceId) },
    select: { module: { select: { code: true } } },
  });
  return rows.map((r) => r.module.code).sort();
};

beforeEach(async () => {
  await resetDb();
});

describe('allowedBusinessModuleCodes', () => {
  it('gratis -> kosong; pro -> 1 (time_tracking); bisnis/enterprise -> semua 4', () => {
    expect(allowedBusinessModuleCodes('gratis')).toEqual([]);
    expect(allowedBusinessModuleCodes('pro')).toEqual(['time_tracking']);
    expect(allowedBusinessModuleCodes('bisnis')).toEqual(['time_tracking', 'crm', 'finance', 'hr']);
    expect(allowedBusinessModuleCodes('enterprise')).toEqual(['time_tracking', 'crm', 'finance', 'hr']);
  });
});

describe('ensurePlanModules', () => {
  it('paket Pro otomatis memasang 1 modul bisnis (time_tracking)', async () => {
    const a = await signUp();
    await ensurePlanModules(prisma, BigInt(a.workspaceId), 'pro');
    expect(await moduleCodes(a.workspaceId)).toEqual(['time_tracking']);
  });

  it('paket Bisnis menambahkan semua modul bisnis', async () => {
    const a = await signUp();
    await setPlan(a.workspaceId, 'bisnis');
    await ensurePlanModules(prisma, BigInt(a.workspaceId), 'bisnis');
    expect(await moduleCodes(a.workspaceId)).toEqual(['crm', 'finance', 'hr', 'time_tracking']);
  });

  it('downgrade Bisnis -> Pro memotong modul di luar 1 modul pertama', async () => {
    const a = await signUp();
    await setPlan(a.workspaceId, 'bisnis');
    await ensurePlanModules(prisma, BigInt(a.workspaceId), 'bisnis');
    expect(await moduleCodes(a.workspaceId)).toEqual(['crm', 'finance', 'hr', 'time_tracking']);
    await ensurePlanModules(prisma, BigInt(a.workspaceId), 'pro');
    expect(await moduleCodes(a.workspaceId)).toEqual(['time_tracking']);
  });

  it('paket Gratis membersihkan semua modul bisnis', async () => {
    const a = await signUp();
    await setPlan(a.workspaceId, 'bisnis');
    await ensurePlanModules(prisma, BigInt(a.workspaceId), 'bisnis');
    await ensurePlanModules(prisma, BigInt(a.workspaceId), 'gratis');
    expect(await moduleCodes(a.workspaceId)).toEqual([]);
  });

  it('workspace berbayar tanpa baris modul diperbaiki oleh repairPaidWorkspaceModules (Bisnis -> semua 4)', async () => {
    const a = await signUp();
    await setPlan(a.workspaceId, 'bisnis');
    expect(await moduleCodes(a.workspaceId)).toEqual([]);
    await repairPaidWorkspaceModules();
    expect(await moduleCodes(a.workspaceId)).toEqual(['crm', 'finance', 'hr', 'time_tracking']);
  });

  it('workspace Pro tanpa baris modul diperbaiki oleh repairPaidWorkspaceModules (Pro -> 1 modul)', async () => {
    const a = await signUp();
    await setPlan(a.workspaceId, 'pro');
    expect(await moduleCodes(a.workspaceId)).toEqual([]);
    await repairPaidWorkspaceModules();
    expect(await moduleCodes(a.workspaceId)).toEqual(['time_tracking']);
  });
});
