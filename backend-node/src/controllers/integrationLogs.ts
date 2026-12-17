import { Request, Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';

const isAdmin = (u: AuthRequest['user']) => !!u && (u.role === 'owner' || u.role === 'admin' || u.role === 'superadmin');

/** Riwayat aktivitas integrasi workspace (paling baru dulu). */
export async function list(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(400).json({ message: 'Workspace tidak ditemukan.' }); return; }
  if (!isAdmin(req.user)) { res.status(403).json({ message: 'Hanya pemilik atau admin yang boleh melihat log integrasi.' }); return; }
  const raw = Number((req as Request).query.limit);
  const take = Number.isFinite(raw) ? Math.min(100, Math.max(1, Math.trunc(raw))) : 25;
  const rows = await prisma.integration_logs.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'desc' }, take });
  res.json({
    logs: rows.map((r) => ({ id: String(r.id), provider: r.provider, status: r.status, message: r.message ?? '', createdAt: r.created_at })),
  });
}
