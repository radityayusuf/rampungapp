import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isStr, parseId } from '../validation';
import { hasPermission } from '../services/authz';

const deny = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin mengelola karyawan.' });
const denyRead = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin melihat data SDM.' });

const text = (v: unknown, max: number): string | null => (isStr(v) ? v.trim().slice(0, max) || null : null);
const date10 = (v: unknown): string | null => (isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const statusOf = (v: unknown): 'active' | 'inactive' => (v === 'inactive' ? 'inactive' : 'active');
const userIdOf = (v: unknown): bigint | null => {
  if (v == null || v === '') return null;
  return parseId(typeof v === 'string' ? v.replace(/^u/, '') : v);
};

const shape = (r: any) => ({
  id: String(r.id),
  userId: r.user_id ? `u${r.user_id}` : null,
  name: r.name,
  position: r.position ?? '',
  department: r.department ?? '',
  joinDate: r.join_date ?? '',
  status: r.status,
  createdAt: r.created_at,
});

export async function list(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(400).json({ message: 'Workspace tidak ditemukan.' }); return; }
  if (!hasPermission(req.user, 'sdm.view')) return void denyRead(res);
  const rows = await prisma.employees.findMany({ where: { workspace_id: wsId }, orderBy: { name: 'asc' } });
  res.json({ employees: rows.map(shape) });
}

export async function create(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'sdm.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const name = text(req.body?.name, 150);
  if (!name) { res.status(422).json({ message: 'Nama karyawan wajib diisi (maksimal 150 karakter).' }); return; }

  const userId = userIdOf(req.body?.userId);
  if (userId) {
    const member = await prisma.workspace_members.findFirst({ where: { workspace_id: wsId, user_id: userId }, select: { id: true } });
    if (!member) { res.status(422).json({ message: 'Pengguna tersebut bukan anggota workspace ini.' }); return; }
  }

  const data = {
    workspace_id: wsId,
    user_id: userId,
    name,
    position: text(req.body?.position, 120),
    department: text(req.body?.department, 120),
    join_date: date10(req.body?.joinDate),
    status: statusOf(req.body?.status),
  };

  // Satu karyawan per akun: perbarui baris yang sudah ada untuk user yang sama.
  const existing = userId ? await prisma.employees.findFirst({ where: { workspace_id: wsId, user_id: userId } }) : null;
  const row = existing
    ? await prisma.employees.update({ where: { id: existing.id }, data })
    : await prisma.employees.create({ data });
  res.status(201).json({ employee: shape(row) });
}

export async function update(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'sdm.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Karyawan tidak ditemukan.' }); return; }

  const row = await prisma.employees.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Karyawan tidak ditemukan.' }); return; }

  const userId = req.body?.userId === undefined ? row.user_id : userIdOf(req.body.userId);
  if (userId && userId !== row.user_id) {
    const member = await prisma.workspace_members.findFirst({ where: { workspace_id: wsId, user_id: userId }, select: { id: true } });
    if (!member) { res.status(422).json({ message: 'Pengguna tersebut bukan anggota workspace ini.' }); return; }
  }

  const data: any = {};
  if (req.body?.name !== undefined) {
    const name = text(req.body.name, 150);
    if (!name) { res.status(422).json({ message: 'Nama karyawan wajib diisi.' }); return; }
    data.name = name;
  }
  if (req.body?.position !== undefined) data.position = text(req.body.position, 120);
  if (req.body?.department !== undefined) data.department = text(req.body.department, 120);
  if (req.body?.joinDate !== undefined) data.join_date = date10(req.body.joinDate);
  if (req.body?.status !== undefined) data.status = statusOf(req.body.status);
  if (req.body?.userId !== undefined) data.user_id = userId;

  const updated = await prisma.employees.update({ where: { id: row.id }, data });
  res.json({ employee: shape(updated) });
}

export async function remove(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'sdm.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Karyawan tidak ditemukan.' }); return; }

  const row = await prisma.employees.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Karyawan tidak ditemukan.' }); return; }
  try {
    await prisma.employees.delete({ where: { id: row.id } });
  } catch {
    res.status(409).json({ message: 'Karyawan ini punya data cuti. Hapus/arsipkan datanya dulu.' });
    return;
  }
  res.json({ ok: true });
}

/** Buat baris karyawan untuk setiap anggota workspace yang belum punya. */
export async function importMembers(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'sdm.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const [members, existing] = await Promise.all([
    prisma.workspace_members.findMany({ where: { workspace_id: wsId }, select: { user_id: true, user: { select: { name: true } } } }),
    prisma.employees.findMany({ where: { workspace_id: wsId, user_id: { not: null } }, select: { user_id: true } }),
  ]);
  const have = new Set(existing.map((e) => String(e.user_id)));
  const missing = members.filter((m) => !have.has(String(m.user_id)));
  if (missing.length) {
    await prisma.employees.createMany({
      data: missing.map((m) => ({ workspace_id: wsId, user_id: m.user_id, name: m.user.name.slice(0, 150), status: 'active' as const })),
    });
  }
  const rows = await prisma.employees.findMany({ where: { workspace_id: wsId }, orderBy: { name: 'asc' } });
  res.json({ imported: missing.length, employees: rows.map(shape) });
}
