import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isSuperadminUser } from '../superadmin';
import { connectedClients, broadcastSync } from '../socket';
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

  const [workspaces, memberships] = await Promise.all([
    prisma.workspaces.findMany({ orderBy: { id: 'desc' }, include: { plan: { select: { code: true } } } }),
    prisma.workspace_members.findMany({
      select: { workspace_id: true, role: true, user: { select: { id: true, name: true, email: true, is_superadmin: true } } },
    }),
  ]);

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
      recordCount: 0,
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
      select: { user_id: true, workspace_id: true, role: true, workspace: { select: { name: true } } },
    }),
  ]);
  const byUser = new Map<bigint, (typeof memberships)[number]>();
  for (const m of memberships) {
    const prev = byUser.get(m.user_id);
    if (!prev || (prev.role !== 'owner' && m.role === 'owner')) byUser.set(m.user_id, m);
  }
  res.json({
    users: users.map((u) => {
      const m = byUser.get(u.id);
      return {
        id: Number(u.id),
        name: u.name,
        email: u.email,
        role: u.is_superadmin ? 'superadmin' : (m?.role ?? 'member'),
        workspaceId: m ? Number(m.workspace_id) : null,
        workspaceName: m?.workspace.name || '—',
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
  const membership = await prisma.workspace_members.findFirst({ where: { user_id: target }, orderBy: { id: 'asc' } });
  if (membership && role !== 'superadmin' && role !== 'owner') {
    await prisma.workspace_members.update({ where: { id: membership.id }, data: { role: role as any } });
  }
  if (membership) await broadcastSync(Number(membership.workspace_id), { rev: 0, senderId: 0, applied: 0 });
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
