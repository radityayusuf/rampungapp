import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { connectedClients, broadcastSync } from '../socket';
import { bumpRev } from '../services/rev';
import { isStr, parseId } from '../validation';
import { isPlan, type Plan } from '../services/plans';
import { planCodeOf } from '../services/workspacePlan';
import { ensurePlanModules } from '../services/workspaceModules';
import { cleanDemoData } from '../services/demoCleanup';
import { slugify } from '../store/translate';
import {
  clearPlatformAdminCache, countActivePlatformAdmins, grantPlatformAdmin, revokePlatformAdmin,
} from '../superadmin';
import { recordAudit, clientIp } from '../services/audit';
import { legacyRoleOf } from '../services/membership';

function isSuperadmin(req: AuthRequest): boolean {
  return req.user?.is_superadmin === true;
}

export async function getSystemStats(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) {
    res.status(403).json({ message: 'Akses ditolak: Hanya Administrator Sistem yang dapat mengakses.' });
    return;
  }
  const t0 = Date.now();
  const [{ v: dbVersion }] = await prisma.$queryRaw<{ v: string }[]>`SELECT VERSION() AS v`;
  const dbLatencyMs = Date.now() - t0;
  const wsClients = connectedClients();

  const [totalUsers, totalWorkspaces, totalProjects, totalTasks, totalUploads, storageSum] = await Promise.all([
    prisma.users.count(),
    prisma.workspaces.count(),
    prisma.projects.count(),
    prisma.tasks.count(),
    prisma.uploads.count(),
    prisma.uploads.aggregate({ _sum: { size: true } }),
  ]);

  res.json({
    totalUsers,
    totalWorkspaces,
    totalRecords: totalProjects + totalTasks,
    totalUploads,
    storageBytes: Number(storageSum._sum.size || 0),
    serverUptimeSeconds: Math.floor(process.uptime()),
    nodeVersion: process.version,
    memoryUsageMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    database: `MySQL ${dbVersion}`,
    dbLatencyMs,
    websocket: wsClients === null ? 'Tidak aktif' : `${wsClients} klien terhubung`,
    timestamp: new Date().toISOString(),
  });
}

export async function getSystemWorkspaces(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }

  const [workspaces, memberships, projCounts, taskCounts, clientCounts, invCounts] = await Promise.all([
    prisma.workspaces.findMany({ orderBy: { id: 'desc' }, include: { plan: { select: { code: true } } } }),
    prisma.workspace_members.findMany({
      select: { workspace_id: true, role: true, role_ref: { select: { key: true, name: true } }, user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.projects.groupBy({ by: ['workspace_id'], where: { deleted_at: null }, _count: { id: true } }),
    prisma.tasks.groupBy({ by: ['workspace_id'], where: { parent_task_id: null, deleted_at: null }, _count: { id: true } }),
    prisma.clients.groupBy({ by: ['workspace_id'], where: { deleted_at: null }, _count: { id: true } }),
    prisma.invoices.groupBy({ by: ['workspace_id'], where: { deleted_at: null }, _count: { id: true } }),
  ]);

  const recordMap = new Map<bigint, number>();
  for (const grp of [projCounts, taskCounts, clientCounts, invCounts]) {
    for (const r of grp) recordMap.set(r.workspace_id, (recordMap.get(r.workspace_id) ?? 0) + r._count.id);
  }

  const result = workspaces.map((w) => {
    const wsMembers = memberships.filter((m) => m.workspace_id === w.id);
    const owner = wsMembers.find((m) => (m.role_ref?.key ?? m.role) === 'owner') ?? wsMembers[0];
    return {
      id: Number(w.id),
      name: w.name,
      slug: w.slug,
      ownerName: owner?.user.name || 'Tanpa Pemilik',
      ownerEmail: owner?.user.email || '-',
      memberCount: wsMembers.length,
      recordCount: recordMap.get(w.id) ?? 0,
      plan: planCodeOf(w),
      planUntil: w.plan_until,
      createdAt: w.created_at,
    };
  });
  res.json({ workspaces: result });
}

export async function getSystemUsers(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const [users, memberships, admins] = await Promise.all([
    prisma.users.findMany({ orderBy: { id: 'desc' } }),
    prisma.workspace_members.findMany({
      orderBy: { id: 'asc' },
      select: { user_id: true, workspace_id: true, role: true, role_ref: { select: { key: true, name: true } }, workspace: { select: { name: true } } },
    }),
    prisma.platform_admins.findMany({ select: { user_id: true, revoked_at: true } }),
  ]);
  const adminSet = new Set(admins.filter((a) => !a.revoked_at).map((a) => String(a.user_id)));
  const byUser = new Map<bigint, (typeof memberships)>();
  for (const m of memberships) {
    byUser.set(m.user_id, [...(byUser.get(m.user_id) ?? []), m]);
  }
  res.json({
    users: users.map((u) => {
      const mine = byUser.get(u.id) ?? [];
      const home = mine.find((m) => m.workspace_id === u.default_workspace_id)
        ?? mine.find((m) => (m.role_ref?.key ?? m.role) === 'owner')
        ?? mine[0];
      const others = mine.length - (home ? 1 : 0);
      return {
        id: Number(u.id),
        name: u.name,
        email: u.email,
        role: home?.role_ref?.key ?? home?.role ?? 'member',
        roleName: home?.role_ref?.name ?? (home?.role === 'owner' ? 'Pemilik' : home?.role === 'admin' ? 'Pengelola' : 'Anggota'),
        workspaceId: home ? Number(home.workspace_id) : 0,
        workspaceName: (home ? home.workspace.name : '(tanpa workspace)') + (others > 0 ? ` (+${others} lainnya)` : ''),
        is_superadmin: adminSet.has(String(u.id)),
        createdAt: u.created_at,
      };
    }),
  });
}

export async function deleteSystemUser(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const target = parseId(req.params.id);
  if (target === null) { res.status(404).json({ message: 'Pengguna tidak ditemukan.' }); return; }
  if (target === req.user?.id) { res.status(422).json({ message: 'Tidak dapat menghapus akun Anda sendiri.' }); return; }
  const found = await prisma.users.findUnique({ where: { id: target } });
  if (!found) { res.status(404).json({ message: 'Pengguna tidak ditemukan.' }); return; }
  if (await isActivePlatformAdmin(target)) {
    res.status(422).json({ message: 'Cabut status Administrator Sistem pengguna ini terlebih dahulu sebelum menghapus akun.' });
    return;
  }

  // Workspace yang dipilikinya ikut dihapus (kaskade) agar tidak ada owner_id menggantung.
  const owned = await prisma.workspaces.findMany({ where: { owner_id: target }, select: { id: true } });
  for (const ws of owned) await prisma.workspaces.delete({ where: { id: ws.id } });
  await prisma.api_tokens.deleteMany({ where: { user_id: target } });
  await prisma.workspace_members.deleteMany({ where: { user_id: target } });
  await prisma.users.delete({ where: { id: target } });
  await recordAudit({
    actorId: req.user?.id, action: 'platform.user_deleted', targetType: 'user', targetId: target,
    meta: { email: found.email, deletedWorkspaces: owned.length }, ip: clientIp(req),
  });
  res.json({ message: 'Pengguna berhasil dihapus dari sistem.' });
}

/** Ubah peran workspace pada workspace bawaan pengguna (bukan peran platform). */
export async function updateSystemUserRole(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const target = parseId(req.params.id);
  const role = req.body?.role;
  const allowed = ['owner', 'admin', 'member'];
  if (!isStr(role) || !allowed.includes(role)) {
    res.status(422).json({ message: 'Peran tidak valid. Gunakan owner, admin, atau member (peran platform dikelola lewat daftar Administrator Sistem).' });
    return;
  }
  const found = await prisma.users.findUnique({ where: { id: target ?? -1 } });
  if (target === null || !found) { res.status(404).json({ message: 'Pengguna tidak ditemukan.' }); return; }

  const membership = (found.default_workspace_id
    ? await prisma.workspace_members.findFirst({ where: { user_id: target, workspace_id: found.default_workspace_id }, include: { role_ref: { select: { key: true } } } })
    : null) ?? await prisma.workspace_members.findFirst({ where: { user_id: target }, orderBy: { id: 'asc' }, include: { role_ref: { select: { key: true } } } });
  if (!membership) { res.status(404).json({ message: 'Pengguna tidak tergabung di workspace mana pun.' }); return; }
  const currentKey = membership.role_ref?.key ?? membership.role;
  if (currentKey === 'owner' && role !== 'owner') {
    // Jangan sampai workspace kehilangan pemiliknya lewat panel platform.
    const ownerCount = await prisma.workspace_members.count({
      where: { workspace_id: membership.workspace_id, OR: [{ role_ref: { key: 'owner' } }, { role_id: null, role: 'owner' }] },
    });
    if (ownerCount <= 1) {
      res.status(422).json({ message: 'Workspace harus memiliki minimal satu Pemilik. Tetapkan Pemilik pengganti lebih dulu.' });
      return;
    }
  }

  const roleRow = await prisma.roles.findUnique({ where: { workspace_id_key: { workspace_id: membership.workspace_id, key: role } }, select: { id: true } });
  await prisma.workspace_members.update({
    where: { id: membership.id },
    data: { ...(roleRow ? { role_id: roleRow.id } : {}), role: legacyRoleOf(role) },
  });
  await recordAudit({
    workspaceId: membership.workspace_id, actorId: req.user?.id, action: 'platform.member_role_changed',
    targetType: 'user', targetId: target, meta: { from: currentKey, to: role }, ip: clientIp(req),
  });
  await bumpRev(membership.workspace_id).catch(() => undefined);
  res.json({ message: 'Role pengguna berhasil diperbarui.', role });
}

// ─── Administrator platform (platform_admins) ───

async function isActivePlatformAdmin(userId: bigint): Promise<boolean> {
  const row = await prisma.platform_admins.findUnique({ where: { user_id: userId }, select: { revoked_at: true } });
  return !!row && !row.revoked_at;
}

export async function listPlatformAdmins(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const rows = await prisma.platform_admins.findMany({
    orderBy: [{ revoked_at: 'asc' }, { granted_at: 'asc' }],
    include: {
      user: { select: { id: true, name: true, email: true } },
      grantor: { select: { id: true, name: true, email: true } },
    },
  });
  res.json({
    admins: rows.map((r) => ({
      user_id: Number(r.user_id),
      name: r.user.name,
      email: r.user.email,
      active: !r.revoked_at,
      granted_at: r.granted_at.toISOString(),
      granted_by: r.grantor ? { id: Number(r.grantor.id), name: r.grantor.name, email: r.grantor.email } : null,
      revoked_at: r.revoked_at ? r.revoked_at.toISOString() : null,
      note: r.note ?? '',
    })),
  });
}

export async function grantPlatformAdminCtrl(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const noteRaw = req.body?.note;
  const note = isStr(noteRaw) ? noteRaw.trim().slice(0, 255) || null : null;
  let target: { id: bigint; name: string; email: string } | null = null;
  if (req.body?.userId !== undefined && req.body?.userId !== null) {
    const id = parseId(String(req.body.userId));
    if (id !== null) target = await prisma.users.findUnique({ where: { id }, select: { id: true, name: true, email: true } });
  } else if (isStr(req.body?.email)) {
    target = await prisma.users.findUnique({ where: { email: req.body.email.trim().toLowerCase() }, select: { id: true, name: true, email: true } });
  }
  if (!target) { res.status(422).json({ message: 'Pengguna yang akan dijadikan Administrator Sistem tidak ditemukan.' }); return; }
  const existing = await prisma.platform_admins.findUnique({ where: { user_id: target.id }, select: { revoked_at: true } });
  if (existing && !existing.revoked_at) { res.status(409).json({ message: 'Pengguna ini sudah menjadi Administrator Sistem.' }); return; }

  await grantPlatformAdmin(target.id, req.user!.id, note);
  await recordAudit({
    actorId: req.user!.id, action: existing ? 'admin.reactivated' : 'admin.granted',
    targetType: 'user', targetId: target.id, meta: { email: target.email, note }, ip: clientIp(req),
  });
  res.status(201).json({ ok: true, admin: { user_id: Number(target.id), name: target.name, email: target.email } });
}

export async function revokePlatformAdminCtrl(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const targetId = parseId(req.params.userId);
  if (targetId === null) { res.status(404).json({ message: 'Administrator Sistem tidak ditemukan.' }); return; }
  const target = await prisma.users.findUnique({ where: { id: targetId }, select: { id: true, name: true, email: true } });
  if (!target || !(await isActivePlatformAdmin(targetId))) {
    res.status(404).json({ message: 'Administrator Sistem aktif tidak ditemukan.' });
    return;
  }
  const activeCount = await countActivePlatformAdmins();
  if (activeCount <= 1) {
    res.status(422).json({ message: 'Minimal satu Administrator Sistem harus tetap aktif.' });
    return;
  }
  await revokePlatformAdmin(targetId);
  clearPlatformAdminCache(targetId);
  await recordAudit({
    actorId: req.user!.id, action: 'admin.revoked',
    targetType: 'user', targetId, meta: { email: target.email }, ip: clientIp(req),
  });
  res.json({ ok: true });
}

/** Superadmin menetapkan paket workspace secara manual (mis. Enterprise hasil negosiasi). */
export async function setWorkspacePlan(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const id = parseId(req.params.id);
  const plan = req.body?.plan;
  const until = req.body?.until;
  if (!isPlan(plan)) { res.status(422).json({ message: 'Paket tidak valid.' }); return; }
  let untilDate: Date | null = null;
  if (until !== undefined && until !== null) {
    untilDate = typeof until === 'string' ? new Date(until) : new Date(NaN);
    if (Number.isNaN(untilDate.getTime()) || untilDate.getTime() <= Date.now() || untilDate.getFullYear() > 2037) {
      res.status(422).json({ message: 'Tanggal berlaku harus di masa depan (paling lambat 2037).' });
      return;
    }
  }
  const ws = id === null ? null : await prisma.workspaces.findUnique({ where: { id: id ?? -1 }, select: { id: true, name: true, slug: true, plan: { select: { code: true } }, plan_until: true } });
  if (!ws) { res.status(404).json({ message: 'Workspace tidak ditemukan.' }); return; }
  const currentPlan = planCodeOf(ws);
  const code = plan === 'bisnis' ? 'business' : plan === 'gratis' ? 'free' : plan;
  const row = await prisma.plans.findUnique({ where: { code: code as any }, select: { id: true } });
  if (!row) { res.status(422).json({ message: 'Paket tidak ditemukan di katalog.' }); return; }
  const targetPlan: Plan = code === 'business' ? 'bisnis' : code === 'free' ? 'gratis' : (code as Plan);

  const updated = await prisma.workspaces.update({
    where: { id: id ?? -1 },
    data: { plan_id: row.id, plan_until: plan === 'gratis' ? null : untilDate, slug: ws.slug || slugify(ws.name), rev: { increment: 1 } },
  });
  if (targetPlan !== currentPlan) {
    await ensurePlanModules(prisma, ws.id, targetPlan);
  }
  await recordAudit({
    workspaceId: id, actorId: req.user?.id, action: 'platform.workspace_plan_changed', targetType: 'workspace', targetId: id,
    meta: { from: ws.plan.code, to: code, planUntil: updated.plan_until?.toISOString() ?? null }, ip: clientIp(req),
  });
  broadcastSync(Number(id), { rev: Number(updated.rev), senderId: Number(req.user?.id ?? 0), applied: 0 });
  res.json({ id: Number(id), plan, planUntil: updated.plan_until?.toISOString() ?? null });
}

/** Periksa (apply=false) atau hapus (apply=true) data contoh lama di semua workspace. */
export async function demoCleanup(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const report = await cleanDemoData({ apply: req.body?.apply === true });
  if (report.applied) {
    for (const w of report.workspaces) {
      const ws = await prisma.workspaces.findUnique({ where: { id: BigInt(w.id) }, select: { rev: true } });
      if (ws) broadcastSync(w.id, { rev: Number(ws.rev), senderId: 0, applied: w.count });
    }
    await recordAudit({ actorId: req.user?.id, action: 'platform.demo_cleanup', meta: { total: report.total }, ip: clientIp(req) });
  }
  res.json(report);
}
