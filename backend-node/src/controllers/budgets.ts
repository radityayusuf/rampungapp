import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isStr, parseId } from '../validation';
import { hasPermission } from '../services/authz';

const deny = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin mengelola anggaran.' });
const denyRead = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin melihat anggaran.' });

const date10 = (v: unknown): string | null => (isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
/** Batasi ke rentang DECIMAL(15,2) agar tidak overflow. */
const money = (v: unknown): string | null => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(n, 9_999_999_999_999.99).toFixed(2);
};

const shape = (r: any) => ({
  id: String(r.id),
  projectId: r.project_id ? `p${r.project_id}` : null,
  amount: Number(r.amount),
  periodStart: r.period_start,
  periodEnd: r.period_end,
  createdAt: r.created_at,
});

export async function list(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(400).json({ message: 'Workspace tidak ditemukan.' }); return; }
  if (!hasPermission(req.user, 'keuangan.view')) return void denyRead(res);
  const rows = await prisma.budgets.findMany({ where: { workspace_id: wsId }, orderBy: [{ period_start: 'desc' }, { id: 'desc' }] });
  res.json({ budgets: rows.map(shape) });
}

export async function create(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'keuangan.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const amount = money(req.body?.amount);
  const periodStart = date10(req.body?.periodStart);
  const periodEnd = date10(req.body?.periodEnd);
  if (amount === null) { res.status(422).json({ message: 'Jumlah anggaran wajib diisi dan tidak boleh negatif.' }); return; }
  if (!periodStart || !periodEnd || periodEnd < periodStart) { res.status(422).json({ message: 'Periode anggaran tidak valid.' }); return; }

  const projectId = req.body?.projectId ? parseId(String(req.body.projectId).replace(/^p/, '')) : null;
  if (projectId) {
    const project = await prisma.projects.findFirst({ where: { id: projectId, workspace_id: wsId }, select: { id: true } });
    if (!project) { res.status(422).json({ message: 'Proyek tidak ditemukan di workspace ini.' }); return; }
  }

  const row = await prisma.budgets.create({
    data: { workspace_id: wsId, project_id: projectId, amount, period_start: periodStart, period_end: periodEnd },
  });
  res.status(201).json({ budget: shape(row) });
}

export async function update(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'keuangan.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Anggaran tidak ditemukan.' }); return; }
  const row = await prisma.budgets.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Anggaran tidak ditemukan.' }); return; }

  const data: any = {};
  if (req.body?.amount !== undefined) {
    const amount = money(req.body.amount);
    if (amount === null) { res.status(422).json({ message: 'Jumlah anggaran tidak valid.' }); return; }
    data.amount = amount;
  }
  if (req.body?.periodStart !== undefined) {
    const d = date10(req.body.periodStart);
    if (!d) { res.status(422).json({ message: 'Tanggal mulai tidak valid.' }); return; }
    data.period_start = d;
  }
  if (req.body?.periodEnd !== undefined) {
    const d = date10(req.body.periodEnd);
    if (!d) { res.status(422).json({ message: 'Tanggal selesai tidak valid.' }); return; }
    data.period_end = d;
  }
  if (req.body?.projectId !== undefined) {
    const projectId = req.body.projectId ? parseId(String(req.body.projectId).replace(/^p/, '')) : null;
    if (projectId) {
      const project = await prisma.projects.findFirst({ where: { id: projectId, workspace_id: wsId }, select: { id: true } });
      if (!project) { res.status(422).json({ message: 'Proyek tidak ditemukan di workspace ini.' }); return; }
    }
    data.project_id = projectId;
  }
  const start = data.period_start ?? row.period_start;
  const end = data.period_end ?? row.period_end;
  if (end < start) { res.status(422).json({ message: 'Periode anggaran tidak valid.' }); return; }

  const updated = await prisma.budgets.update({ where: { id: row.id }, data });
  res.json({ budget: shape(updated) });
}

export async function remove(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'keuangan.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Anggaran tidak ditemukan.' }); return; }
  const row = await prisma.budgets.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Anggaran tidak ditemukan.' }); return; }
  await prisma.budgets.delete({ where: { id: row.id } });
  res.json({ ok: true });
}
