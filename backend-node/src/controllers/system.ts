import { bumpRev } from '../services/rev';
import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isSuperadminUser } from '../superadmin';
import { connectedClients } from '../socket';
import { isStr, parseId } from '../validation';
import { effectivePlan, isPlan } from '../services/plans';
import { broadcastSync } from '../socket';
import { cleanDemoData } from '../services/demoCleanup';

function isSuperadmin(req: AuthRequest): boolean {
  return isSuperadminUser(req.user);
}

export async function getSystemStats(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) {
    res.status(403).json({ message: 'Akses ditolak: Hanya Administrator Sistem yang dapat mengakses.' });
    return;
  }

  // Diukur sungguhan: versi dan waktu tanggap database, bukan teks tetap.
  const t0 = Date.now();
  const [{ v: dbVersion }] = await prisma.$queryRaw<{ v: string }[]>`SELECT VERSION() AS v`;
  const dbLatencyMs = Date.now() - t0;
  const ws = connectedClients();

  const [totalUsers, totalWorkspaces, totalRecords, totalUploads, storageSum] = await Promise.all([
    prisma.users.count(),
    prisma.workspaces.count(),
    prisma.records.count(),
    prisma.uploads.count(),
    prisma.uploads.aggregate({ _sum: { size: true } }),
  ]);

  res.json({
    totalUsers,
    totalWorkspaces,
    totalRecords,
    totalUploads,
    storageBytes: Number(storageSum._sum.size || 0),
    serverUptimeSeconds: Math.floor(process.uptime()),
    nodeVersion: process.version,
    memoryUsageMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    database: `MySQL ${dbVersion}`,
    dbLatencyMs,
    websocket: ws === null ? 'Tidak aktif' : `${ws} klien terhubung`,
    timestamp: new Date().toISOString(),
  });
}

export async function getSystemWorkspaces(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) {
    res.status(403).json({ message: 'Akses ditolak.' });
    return;
  }

  const [workspaces, users, members, records] = await Promise.all([
    prisma.workspaces.findMany({ orderBy: { id: 'desc' } }),
    prisma.users.findMany({ select: { id: true, name: true, email: true } }),
    prisma.memberships.findMany({ select: { workspace_id: true, user_id: true, role: true } }),
    prisma.records.groupBy({ by: ['workspace_id'], _count: { id: true } }),
  ]);

  const recordMap = new Map(records.map((r) => [Number(r.workspace_id), r._count.id]));
  const userMap = new Map(users.map((u) => [u.id, u]));

  const result = workspaces.map((w) => {
    const wsMembers = members.filter((m) => m.workspace_id === w.id);
    const ownerM = wsMembers.find((m) => m.role === 'owner') ?? wsMembers[0];
    const owner = ownerM ? userMap.get(ownerM.user_id) : undefined;
    return {
      id: Number(w.id),
      name: w.name,
      ownerName: owner?.name || 'Tanpa Pemilik',
      ownerEmail: owner?.email || '-',
      memberCount: wsMembers.length,
      recordCount: recordMap.get(Number(w.id)) || 0,
      plan: effectivePlan(w),
      planUntil: w.plan_until,
      createdAt: w.created_at,
    };
  });

  res.json({ workspaces: result });
}

export async function getSystemUsers(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) {
    res.status(403).json({ message: 'Akses ditolak.' });
    return;
  }

  const [users, workspaces, members] = await Promise.all([
    prisma.users.findMany({ orderBy: { id: 'desc' } }),
    prisma.workspaces.findMany(),
    prisma.memberships.findMany({ select: { workspace_id: true, user_id: true, role: true } }),
  ]);

  const wsMap = new Map(workspaces.map((w) => [Number(w.id), w.name]));

  // Peran yang ditampilkan: superadmin (platform), selain itu peran di workspace bawaannya.
  const result = users.map((u) => {
    const mine = members.filter((m) => m.user_id === u.id);
    const home = mine.find((m) => m.workspace_id === u.workspace_id) ?? mine[0];
    const others = mine.length - (home ? 1 : 0);
    return {
      id: Number(u.id),
      name: u.name,
      email: u.email,
      role: u.role === 'superadmin' ? 'superadmin' : home?.role ?? 'member',
      workspaceId: home ? Number(home.workspace_id) : 0,
      workspaceName: (home ? wsMap.get(Number(home.workspace_id)) ?? 'Workspace ' + home.workspace_id : '(tanpa workspace)') + (others > 0 ? ` (+${others} lainnya)` : ''),
      createdAt: u.created_at,
    };
  });

  res.json({ users: result });
}

export async function deleteSystemUser(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) {
    res.status(403).json({ message: 'Akses ditolak.' });
    return;
  }

  const target = parseId(req.params.id);
  if (target === null) {
    res.status(404).json({ message: 'Pengguna tidak ditemukan.' });
    return;
  }
  if (target === req.user?.id) {
    res.status(422).json({ message: 'Tidak dapat menghapus akun Anda sendiri.' });
    return;
  }

  const found = await prisma.users.findUnique({ where: { id: target } });
  if (!found) {
    res.status(404).json({ message: 'Pengguna tidak ditemukan.' });
    return;
  }

  await prisma.api_tokens.deleteMany({ where: { user_id: target } });
  await prisma.memberships.deleteMany({ where: { user_id: target } });
  await prisma.users.delete({ where: { id: target } });

  res.json({ message: 'Pengguna berhasil dihapus dari sistem.' });
}

export async function updateSystemUserRole(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) {
    res.status(403).json({ message: 'Akses ditolak.' });
    return;
  }

  const target = parseId(req.params.id);
  const role = req.body?.role;
  const allowed = ['superadmin', 'owner', 'admin', 'member'];
  if (!isStr(role) || !allowed.includes(role)) {
    res.status(422).json({ message: 'Role tidak valid.' });
    return;
  }
  if (target === null || !(await prisma.users.findUnique({ where: { id: target } }))) {
    res.status(404).json({ message: 'Pengguna tidak ditemukan.' });
    return;
  }

  // superadmin = peran platform. Peran lain berlaku di workspace bawaan pengguna (dan mencabut superadmin).
  const updated = await prisma.users.update({ where: { id: target }, data: { role: role === 'superadmin' ? 'superadmin' : 'member' } });
  if (role !== 'superadmin' && updated.workspace_id) {
    await prisma.memberships.updateMany({ where: { workspace_id: updated.workspace_id, user_id: target }, data: { role } });
  }
  if (updated.workspace_id) await bumpRev(updated.workspace_id);

  res.json({ message: 'Role pengguna berhasil diperbarui.', role });
}

/** Superadmin menetapkan paket workspace secara manual (mis. Enterprise hasil negosiasi, kompensasi). */
export async function setWorkspacePlan(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) {
    res.status(403).json({ message: 'Akses ditolak.' });
    return;
  }
  const id = parseId(req.params.id);
  const plan = req.body?.plan;
  const until = req.body?.until;
  if (!isPlan(plan)) {
    res.status(422).json({ message: 'Paket tidak valid.' });
    return;
  }
  let untilDate: Date | null = null;
  if (until !== undefined && until !== null) {
    untilDate = typeof until === 'string' ? new Date(until) : new Date(NaN);
    if (Number.isNaN(untilDate.getTime()) || untilDate.getTime() <= Date.now() || untilDate.getFullYear() > 2037) {
      res.status(422).json({ message: 'Tanggal berlaku harus di masa depan (paling lambat 2037).' });
      return;
    }
  }
  if (id === null || !(await prisma.workspaces.findUnique({ where: { id } }))) {
    res.status(404).json({ message: 'Workspace tidak ditemukan.' });
    return;
  }
  const ws = await prisma.workspaces.update({ where: { id }, data: { plan, plan_until: plan === 'gratis' ? null : untilDate, rev: { increment: 1 } } });
  broadcastSync(Number(id), { rev: Number(ws.rev), senderId: Number(req.user?.id ?? 0), applied: 0 });
  res.json({ id: Number(id), plan, planUntil: ws.plan_until?.toISOString() ?? null });
}

/** Periksa (apply=false) atau hapus (apply=true) data contoh lama di semua workspace. Khusus superadmin. */
export async function demoCleanup(req: AuthRequest, res: Response): Promise<void> {
  if (!isSuperadmin(req)) {
    res.status(403).json({ message: 'Akses ditolak.' });
    return;
  }
  const report = await cleanDemoData({ apply: req.body?.apply === true });
  if (report.applied) {
    for (const w of report.workspaces) {
      const ws = await prisma.workspaces.findUnique({ where: { id: BigInt(w.id) }, select: { rev: true } });
      if (ws) broadcastSync(w.id, { rev: Number(ws.rev), senderId: 0, applied: w.count });
    }
  }
  res.json(report);
}
