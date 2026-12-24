import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isStr, parseId } from '../validation';
import { hasPermission } from '../services/authz';

const deny = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin mengelola label.' });
const denyRead = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin melihat label.' });

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const colorOf = (v: unknown): string | null => (isStr(v) && COLOR_RE.test(v) ? v.toLowerCase() : null);
const nameOf = (v: unknown): string | null => {
  if (!isStr(v)) return null;
  const n = v.trim();
  return n.length >= 1 && n.length <= 80 ? n : null;
};
const shape = (r: any) => ({ id: String(r.id), name: r.name, color: r.color ?? '#ECEEEA' });

export async function list(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(400).json({ message: 'Workspace tidak ditemukan.' }); return; }
  if (!hasPermission(req.user, 'proyek.view')) return void denyRead(res);
  const rows = await prisma.task_labels.findMany({ where: { workspace_id: wsId }, orderBy: { name: 'asc' } });
  res.json({ labels: rows.map(shape) });
}

export async function create(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'proyek.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const name = nameOf(req.body?.name);
  if (!name) { res.status(422).json({ message: 'Nama label wajib diisi (1–80 karakter).' }); return; }
  const dup = await prisma.task_labels.findFirst({ where: { workspace_id: wsId, name } });
  if (dup) { res.status(409).json({ message: 'Label dengan nama itu sudah ada.' }); return; }
  const row = await prisma.task_labels.create({ data: { workspace_id: wsId, name, color: colorOf(req.body?.color) ?? '#ECEEEA' } });
  res.status(201).json({ label: shape(row) });
}

export async function update(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'proyek.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Label tidak ditemukan.' }); return; }
  const row = await prisma.task_labels.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Label tidak ditemukan.' }); return; }

  const data: any = {};
  let newName: string | null = null;
  if (req.body?.name !== undefined) {
    const name = nameOf(req.body.name);
    if (!name) { res.status(422).json({ message: 'Nama label wajib diisi (1–80 karakter).' }); return; }
    const dup = await prisma.task_labels.findFirst({ where: { workspace_id: wsId, name, id: { not: row.id } } });
    if (dup) { res.status(409).json({ message: 'Label dengan nama itu sudah ada.' }); return; }
    data.name = name;
    newName = name !== row.name ? name : null;
  }
  if (req.body?.color !== undefined) data.color = colorOf(req.body.color) ?? row.color;

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.task_labels.update({ where: { id: row.id }, data });
    // Tugas menyimpan label sebagai teks; samakan teksnya agar rename ikut terlihat di semua tugas.
    if (newName) await tx.tasks.updateMany({ where: { workspace_id: wsId, label: row.name }, data: { label: newName } });
    return u;
  });
  res.json({ label: shape(updated) });
}

export async function remove(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'proyek.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Label tidak ditemukan.' }); return; }
  const row = await prisma.task_labels.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Label tidak ditemukan.' }); return; }
  await prisma.task_labels.delete({ where: { id: row.id } });
  res.json({ ok: true });
}
