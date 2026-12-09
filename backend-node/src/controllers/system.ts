import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isSuperadminUser } from '../superadmin';
import { connectedClients, broadcastSync } from '../socket';
import { bumpRev } from '../services/rev';
import { isStr, parseId } from '../validation';
import { isPlan } from '../services/plans';
import { planCodeOf } from '../services/workspacePlan';
import { cleanDemoData } from '../services/demoCleanup';
import { slugify } from '../store/translate';

function isSuperadmin(req: AuthRequest): boolean {
  return isSuperadminUser(req.user);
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
      select: { workspace_id: true, role: true, user: { select: { id: true, name: true, email: true, is_superadmin: true } } },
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
    const owner = wsMembers.find((m) => m.role === 'owner') ?? wsMembers[0];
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
  const [users, memberships] = await Promise.all([
    prisma.users.findMany({ orderBy: { id: 'desc' } }),
    prisma.workspace_members.findMany({
      orderBy: { id: 'asc' },
      select: { user_id: true, workspace_id: true, role: true, workspace: { select: { name: true } } },
    }),
  ]);
  const byUser = new Map<bigint, (typeof memberships)>();
  for (const m of memberships) {
    byUser.set(m.user_id, [...(byUser.get(m.user_id) ?? []), m]);
  }
  res.json({
    users: users.map((u) => {
      const mine = byUser.get(u.id) ?? [];
      const home = mine.find((m) => m.workspace_id === u.default_workspace_id)
        ?? mine.find((m) => m.role === 'owner')
        ?? mine[0];
      const others = mine.length - (home ? 1 : 0);
      return {
        id: Number(u.id),
        name: u.name,
        email: u.email,
        role: u.is_superadmin ? 'superadmin' : (home?.role ?? 'member'),
        workspaceId: home ? Number(home.workspace_id) : 0,
        workspaceName: (home ? home.workspace.name : '(tanpa workspace)') + (others > 0 ? ` (+${others} lainnya)` : ''),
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

  // Workspace yang dipilikinya ikut dihapus (kaskade) agar tidak ada owner_id menggantung.
  const owned = await prisma.workspaces.findMany({ where: { owner_id: target }, select: { id: true } });
  for (const ws of owned) await prisma.workspaces.delete({ where: { id: ws.id } });
  await prisma.api_tokens.deleteMany({ where: { user_id: target } });
  await prisma.workspace_members.deleteMany({ where: { user_id: target } });
  await prisma.users.delete({ where: { id: target } });
  res.json({ message: 'Pengguna berhasil dihapus dari sistem.' });
}

export async function updateSystemUserRole(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) { res.status(403).json({ message: 'Akses ditolak.' }); return; }
  const target = parseId(req.params.id);
  const role = req.body?.role;
  const allowed = ['superadmin', 'owner', 'admin', 'member'];
  if (!isStr(role) || !allowed.includes(role)) { res.status(422).json({ message: 'Role tidak valid.' }); return; }
  const found = await prisma.users.findUnique({ where: { id: target ?? -1 } });
  if (target === null || !found) { res.status(404).json({ message: 'Pengguna tidak ditemukan.' }); return; }

  await prisma.users.update({ where: { id: target }, data: { is_superadmin: role === 'superadmin' } });
  const membership = (found.default_workspace_id
    ? await prisma.workspace_members.findFirst({ where: { user_id: target, workspace_id: found.default_workspace_id } })
    : null) ?? await prisma.workspace_members.findFirst({ where: { user_id: target }, orderBy: { id: 'asc' } });
  if (membership && (role === 'owner' || role === 'admin' || role === 'member')) {
    await prisma.workspace_members.update({ where: { id: membership.id }, data: { role } });
  }
  if (membership) await bumpRev(membership.workspace_id).catch(() => undefined);
  res.json({ message: 'Role pengguna berhasil diperbarui.', role });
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
  const ws = id === null ? null : await prisma.workspaces.findUnique({ where: { id: id ?? -1 }, select: { id: true, name: true, slug: true } });
  if (!ws) { res.status(404).json({ message: 'Workspace tidak ditemukan.' }); return; }
  const code = plan === 'bisnis' ? 'business' : plan === 'gratis' ? 'free' : plan;
  const row = await prisma.plans.findUnique({ where: { code: code as any }, select: { id: true } });
  if (!row) { res.status(422).json({ message: 'Paket tidak ditemukan di katalog.' }); return; }

  const updated = await prisma.workspaces.update({
    where: { id: id ?? -1 },
    data: { plan_id: row.id, plan_until: plan === 'gratis' ? null : untilDate, slug: ws.slug || slugify(ws.name), rev: { increment: 1 } },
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
  }
  res.json(report);
}
