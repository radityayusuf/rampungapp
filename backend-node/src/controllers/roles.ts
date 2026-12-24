import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isStr, parseId } from '../validation';
import {
  DEFAULT_ROLES, DEFAULT_ROLE_MAP, PAGE_LABELS, PERMISSIONS, PERMISSION_CODES,
  clearAuthzCache, defaultPermissionsOf, hasPermission, isPermissionCode, normalizePermissions,
} from '../services/authz';
import { recordAudit } from '../services/audit';
import { bumpRev } from '../services/rev';
import { legacyRoleOf } from '../services/membership';

const forbid = (res: Response, message: string) => { res.status(403).json({ message }); };

function ipOf(req: AuthRequest): string | null {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim().slice(0, 64);
  return req.ip ? req.ip.slice(0, 64) : null;
}

function slugKey(name: string): string {
  const base = name
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 40);
  return base || 'peran';
}

function validatePermissionInput(value: unknown): { ok: true; codes: string[] } | { ok: false; message: string } {
  if (!Array.isArray(value)) return { ok: false, message: 'Daftar izin harus berupa array.' };
  const unknown = value.filter((v) => !isPermissionCode(v));
  if (unknown.length) return { ok: false, message: `Izin tidak dikenal: ${unknown.slice(0, 5).join(', ')}` };
  return { ok: true, codes: normalizePermissions(value) };
}

function serializeRole(role: {
  id: bigint; key: string; name: string; description: string | null; is_owner: boolean; is_system: boolean; position: number;
  permissions: { code: string }[];
}, memberCount = 0) {
  return {
    id: Number(role.id),
    key: role.key,
    name: role.name,
    description: role.description ?? '',
    is_owner: role.is_owner,
    is_system: role.is_system,
    position: role.position,
    permissions: role.permissions.map((p) => p.code),
    member_count: memberCount,
  };
}

async function memberCounts(wsId: bigint): Promise<Map<string, number>> {
  const rows = await prisma.workspace_members.groupBy({
    by: ['role_id'], where: { workspace_id: wsId, role_id: { not: null } }, _count: { id: true },
  });
  const m = new Map<string, number>();
  for (const r of rows) if (r.role_id !== null) m.set(String(r.role_id), r._count.id);
  return m;
}

async function audit(req: AuthRequest, action: string, targetId: string | number | bigint, meta?: Record<string, unknown>) {
  await recordAudit({
    workspaceId: req.user?.workspace_id, actorId: req.user?.id, action,
    targetType: 'role', targetId, meta: meta ?? null, ip: ipOf(req),
  });
}

/** Katalog izin + preset untuk UI pengaturan peran. */
export async function catalog(req: AuthRequest, res: Response): Promise<void> {
  if (!req.user) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  res.json({
    pages: Object.entries(PAGE_LABELS).map(([key, label]) => ({ key, label })),
    permissions: PERMISSIONS,
    defaults: DEFAULT_ROLES.map((r) => ({
      key: r.key, name: r.name, description: r.description, is_owner: !!r.isOwner,
      permissions: r.permissions === 'all' ? [...PERMISSION_CODES] : r.permissions,
    })),
  });
}

/** Daftar peran workspace beserta izinnya. Bisa dibaca oleh anggota.view atau peran.manage. */
export async function list(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'anggota.view') && !hasPermission(user, 'peran.manage')) {
    forbid(res, 'Akses ditolak: Anda tidak memiliki izin melihat daftar peran.');
    return;
  }
  const wsId = BigInt(user.workspace_id);
  const [roles, counts] = await Promise.all([
    prisma.roles.findMany({
      where: { workspace_id: wsId },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      include: { permissions: { select: { code: true } } },
    }),
    memberCounts(wsId),
  ]);
  res.json({ roles: roles.map((r) => serializeRole(r, counts.get(String(r.id)) ?? 0)) });
}

export async function create(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'peran.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengelola peran.'); return; }
  const wsId = BigInt(user.workspace_id);

  const nameRaw = req.body?.name;
  if (!isStr(nameRaw) || !nameRaw.trim() || nameRaw.trim().length > 80) {
    res.status(422).json({ message: 'Nama peran wajib diisi (maksimal 80 karakter).' });
    return;
  }
  const name = nameRaw.trim();
  const descriptionRaw = req.body?.description;
  if (descriptionRaw !== undefined && descriptionRaw !== null && !isStr(descriptionRaw)) {
    res.status(422).json({ message: 'Deskripsi peran tidak valid.' });
    return;
  }
  const description = isStr(descriptionRaw) ? descriptionRaw.trim().slice(0, 255) || null : null;

  let permissions: string[];
  if (req.body?.permissions !== undefined) {
    const v = validatePermissionInput(req.body.permissions);
    if (!v.ok) { res.status(422).json({ message: v.message }); return; }
    permissions = v.codes;
  } else if (req.body?.duplicateFrom !== undefined && req.body?.duplicateFrom !== null) {
    const srcId = parseId(String(req.body.duplicateFrom));
    const src = srcId === null ? null : await prisma.roles.findFirst({
      where: { id: srcId, workspace_id: wsId },
      include: { permissions: { select: { code: true } } },
    });
    if (!src) { res.status(422).json({ message: 'Peran sumber tidak ditemukan.' }); return; }
    permissions = normalizePermissions(src.permissions.map((p) => p.code));
  } else {
    permissions = normalizePermissions(['beranda.view']);
  }

  // Key unik per workspace berdasarkan nama.
  const baseKey = slugKey(name);
  let key = baseKey;
  for (let i = 2; i < 1000; i++) {
    const exists = await prisma.roles.findUnique({ where: { workspace_id_key: { workspace_id: wsId, key } }, select: { id: true } });
    if (!exists) break;
    key = `${baseKey.slice(0, 40)}-${i}`;
  }
  const maxPos = await prisma.roles.aggregate({ where: { workspace_id: wsId }, _max: { position: true } });

  const role = await prisma.roles.create({
    data: {
      workspace_id: wsId, key, name, description,
      is_owner: false, is_system: false, position: (maxPos._max.position ?? 0) + 1,
      permissions: { create: permissions.map((code) => ({ code })) },
    },
    include: { permissions: { select: { code: true } } },
  });
  clearAuthzCache();
  await audit(req, 'role.created', role.id, { key, name, permissions });
  await bumpRev(user.workspace_id);
  res.status(201).json({ role: serializeRole(role, 0) });
}

export async function update(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'peran.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengelola peran.'); return; }
  const wsId = BigInt(user.workspace_id);
  const id = parseId(req.params.id);
  const role = id === null ? null : await prisma.roles.findFirst({
    where: { id, workspace_id: wsId }, include: { permissions: { select: { code: true } } },
  });
  if (!role) { res.status(404).json({ message: 'Peran tidak ditemukan.' }); return; }
  if (role.is_owner) { res.status(422).json({ message: 'Peran Pemilik tidak dapat diubah.' }); return; }

  let name = role.name;
  if (req.body?.name !== undefined) {
    if (!isStr(req.body.name) || !req.body.name.trim() || req.body.name.trim().length > 80) {
      res.status(422).json({ message: 'Nama peran wajib diisi (maksimal 80 karakter).' }); return;
    }
    const nextName = req.body.name.trim();
    if (role.is_system && nextName !== role.name) {
      res.status(422).json({ message: 'Nama peran bawaan tidak dapat diubah. Duplikat peran untuk membuat versi kustom.' });
      return;
    }
    name = nextName;
  }
  let description = role.description;
  if (req.body?.description !== undefined) {
    if (req.body.description !== null && !isStr(req.body.description)) {
      res.status(422).json({ message: 'Deskripsi peran tidak valid.' }); return;
    }
    description = isStr(req.body.description) ? req.body.description.trim().slice(0, 255) || null : null;
  }

  let nextPermissions: string[] | null = null;
  if (req.body?.permissions !== undefined) {
    const v = validatePermissionInput(req.body.permissions);
    if (!v.ok) { res.status(422).json({ message: v.message }); return; }
    nextPermissions = v.codes;
    // Cegah pencabutan izin kelola peran dari peran sendiri (kecuali Pemilik).
    if (user.role_id && role.id === user.role_id && !nextPermissions.includes('peran.manage')) {
      res.status(422).json({ message: 'Anda tidak dapat mencabut izin kelola peran dari peran Anda sendiri.' });
      return;
    }
  }

  const before = role.permissions.map((p) => p.code).sort();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.roles.update({ where: { id: role.id }, data: { name, description } });
    if (nextPermissions) {
      await tx.role_permissions.deleteMany({ where: { role_id: role.id } });
      if (nextPermissions.length) {
        await tx.role_permissions.createMany({ data: nextPermissions.map((code) => ({ role_id: role.id, code })) });
      }
    }
    return tx.roles.findUniqueOrThrow({ where: { id: role.id }, include: { permissions: { select: { code: true } } } });
  });
  clearAuthzCache();
  const after = updated.permissions.map((p) => p.code).sort();
  await audit(req, 'role.updated', role.id, {
    key: role.key, name,
    added: after.filter((c) => !before.includes(c)),
    removed: before.filter((c) => !after.includes(c)),
  });
  await bumpRev(user.workspace_id);
  res.json({ role: serializeRole(updated) });
}

export async function duplicate(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'peran.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengelola peran.'); return; }
  const wsId = BigInt(user.workspace_id);
  const id = parseId(req.params.id);
  const src = id === null ? null : await prisma.roles.findFirst({
    where: { id, workspace_id: wsId }, include: { permissions: { select: { code: true } } },
  });
  if (!src) { res.status(404).json({ message: 'Peran tidak ditemukan.' }); return; }

  const baseName = `${src.name} (salinan)`.slice(0, 74);
  let name = baseName;
  for (let i = 2; i < 1000; i++) {
    const exists = await prisma.roles.findFirst({ where: { workspace_id: wsId, name }, select: { id: true } });
    if (!exists) break;
    name = `${src.name} (salinan ${i})`.slice(0, 80);
  }
  const baseKey = slugKey(src.key || src.name);
  let key = baseKey;
  for (let i = 2; i < 1000; i++) {
    const exists = await prisma.roles.findUnique({ where: { workspace_id_key: { workspace_id: wsId, key } }, select: { id: true } });
    if (!exists) break;
    key = `${baseKey.slice(0, 40)}-${i}`;
  }
  const perms = normalizePermissions(src.permissions.map((p) => p.code));
  const maxPos = await prisma.roles.aggregate({ where: { workspace_id: wsId }, _max: { position: true } });
  const role = await prisma.roles.create({
    data: {
      workspace_id: wsId, key, name, description: src.description,
      is_owner: false, is_system: false, position: (maxPos._max.position ?? 0) + 1,
      permissions: { create: perms.map((code) => ({ code })) },
    },
    include: { permissions: { select: { code: true } } },
  });
  clearAuthzCache();
  await audit(req, 'role.duplicated', role.id, { from: src.key, key, name });
  await bumpRev(user.workspace_id);
  res.status(201).json({ role: serializeRole(role, 0) });
}

/** Kembalikan peran bawaan ke nama/deskripsi/izin bawaannya. */
export async function reset(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'peran.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengelola peran.'); return; }
  const wsId = BigInt(user.workspace_id);
  const id = parseId(req.params.id);
  const role = id === null ? null : await prisma.roles.findFirst({ where: { id, workspace_id: wsId } });
  if (!role) { res.status(404).json({ message: 'Peran tidak ditemukan.' }); return; }
  if (role.is_owner) { res.status(422).json({ message: 'Peran Pemilik tidak dapat diubah.' }); return; }
  const def = DEFAULT_ROLE_MAP.get(role.key);
  if (!role.is_system || !def) { res.status(422).json({ message: 'Hanya peran bawaan yang dapat dikembalikan ke pengaturan awal.' }); return; }
  const perms = normalizePermissions(defaultPermissionsOf(role.key));
  if (user.role_id && role.id === user.role_id && !perms.includes('peran.manage')) {
    res.status(422).json({ message: 'Anda tidak dapat mencabut izin kelola peran dari peran Anda sendiri.' });
    return;
  }
  const updated = await prisma.$transaction(async (tx) => {
    await tx.roles.update({ where: { id: role.id }, data: { name: def.name, description: def.description } });
    await tx.role_permissions.deleteMany({ where: { role_id: role.id } });
    await tx.role_permissions.createMany({ data: perms.map((code) => ({ role_id: role.id, code })) });
    return tx.roles.findUniqueOrThrow({ where: { id: role.id }, include: { permissions: { select: { code: true } } } });
  });
  clearAuthzCache();
  await audit(req, 'role.reset', role.id, { key: role.key });
  await bumpRev(user.workspace_id);
  res.json({ role: serializeRole(updated) });
}

export async function remove(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'peran.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengelola peran.'); return; }
  const wsId = BigInt(user.workspace_id);
  const id = parseId(req.params.id);
  const role = id === null ? null : await prisma.roles.findFirst({ where: { id, workspace_id: wsId } });
  if (!role) { res.status(404).json({ message: 'Peran tidak ditemukan.' }); return; }
  if (role.is_owner) { res.status(422).json({ message: 'Peran Pemilik tidak dapat dihapus.' }); return; }
  if (role.is_system) { res.status(422).json({ message: 'Peran bawaan tidak dapat dihapus. Ubah izinnya atau duplikat untuk membuat versi kustom.' }); return; }

  const used = await prisma.workspace_members.count({ where: { workspace_id: wsId, role_id: role.id } });
  let reassignTo: { id: bigint; key: string } | null = null;
  if (used > 0) {
    const targetId = req.body?.reassignTo !== undefined && req.body?.reassignTo !== null ? parseId(String(req.body.reassignTo)) : null;
    if (targetId === null) {
      res.status(422).json({ message: `Peran masih dipakai ${used} anggota. Pindahkan anggota ke peran lain terlebih dahulu.` });
      return;
    }
    reassignTo = await prisma.roles.findFirst({ where: { id: targetId, workspace_id: wsId }, select: { id: true, key: true } });
    if (!reassignTo || reassignTo.id === role.id) {
      res.status(422).json({ message: 'Peran pengganti tidak valid.' });
      return;
    }
  }

  await prisma.$transaction(async (tx) => {
    if (reassignTo) {
      await tx.workspace_members.updateMany({
        where: { workspace_id: wsId, role_id: role.id },
        data: { role_id: reassignTo.id, role: legacyRoleOf(reassignTo.key) },
      });
    }
    await tx.roles.delete({ where: { id: role.id } });
  });
  clearAuthzCache();
  await audit(req, 'role.deleted', role.id, { key: role.key, reassignedTo: reassignTo?.key ?? null, movedMembers: used });
  await bumpRev(user.workspace_id);
  res.json({ ok: true, movedMembers: used });
}

/** Jejak audit workspace (butuh audit.view). */
export async function listAudit(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'audit.view')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin melihat audit.'); return; }
  const limitRaw = Number(req.query?.limit);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 100) : 50;
  const beforeRaw = req.query?.beforeId !== undefined ? parseId(String(req.query.beforeId)) : null;
  const rows = await prisma.audit_events.findMany({
    where: { workspace_id: BigInt(user.workspace_id), ...(beforeRaw ? { id: { lt: beforeRaw } } : {}) },
    orderBy: { id: 'desc' },
    take: limit,
  });
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter((x): x is bigint => x !== null))];
  const actors = actorIds.length
    ? await prisma.users.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, email: true } })
    : [];
  const actorMap = new Map(actors.map((a) => [String(a.id), a]));
  res.json({
    events: rows.map((r) => ({
      id: Number(r.id),
      actor_id: r.actor_id === null ? null : Number(r.actor_id),
      actor_name: r.actor_id !== null ? actorMap.get(String(r.actor_id))?.name ?? 'Pengguna' : 'Sistem',
      action: r.action,
      target_type: r.target_type,
      target_id: r.target_id,
      meta: r.meta_json ? safeJson(r.meta_json) : null,
      ip: r.ip,
      created_at: r.created_at ? r.created_at.toISOString() : null,
    })),
  });
}

function safeJson(s: string): unknown {
  try { return JSON.parse(s); } catch { return null; }
}
