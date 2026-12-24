import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { createWorkspace as createCatalogWorkspace } from './catalog';
import { DEFAULT_ROLE_MAP, ensureWorkspaceRoles, resolveMemberAccess } from './authz';

export type WorkspaceRole = 'owner' | 'admin' | 'member';
type Db = Prisma.TransactionClient | typeof prisma;

export const MAX_OWNED_WORKSPACES = 10;

export async function membershipOf(db: Db, workspaceId: bigint, userId: bigint) {
  return db.workspace_members.findUnique({
    where: { workspace_id_user_id: { workspace_id: workspaceId, user_id: userId } },
  });
}

/** Petakan key role ke enum lama (kolom transisi). Role kustom menjadi 'member'. */
export function legacyRoleOf(key: string): WorkspaceRole {
  return key === 'owner' || key === 'admin' ? key : 'member';
}

/**
 * Tambah anggota dengan role tertentu (role_id diutamakan; key dipakai untuk fallback).
 * Kolom enum `role` tetap diisi agar kompatibel selama masa transisi.
 */
export async function addMember(
  db: Db,
  workspaceId: bigint,
  userId: bigint,
  role: bigint | string = 'member',
) {
  let roleId: bigint | null = null;
  let key = typeof role === 'string' ? role : 'member';
  if (typeof role === 'bigint') {
    const found = await db.roles.findUnique({ where: { id: role }, select: { id: true, key: true, workspace_id: true } });
    if (found && found.workspace_id === workspaceId) {
      roleId = found.id;
      key = found.key;
    }
  } else {
    let found = await db.roles.findUnique({ where: { workspace_id_key: { workspace_id: workspaceId, key: role } }, select: { id: true, key: true } });
    if (!found) {
      const roles = await ensureWorkspaceRoles(db, workspaceId);
      const id = roles.get(role);
      if (id) found = { id, key: role };
    }
    if (found) { roleId = found.id; key = found.key; }
  }
  return db.workspace_members.upsert({
    where: { workspace_id_user_id: { workspace_id: workspaceId, user_id: userId } },
    create: { workspace_id: workspaceId, user_id: userId, role: legacyRoleOf(key), role_id: roleId, joined_at: new Date() },
    update: { role: legacyRoleOf(key), role_id: roleId },
  });
}

/** Workspace baru dengan pengguna sebagai pemilik; dijadikan workspace bawaannya. */
export async function createUserWorkspace(db: Prisma.TransactionClient, userId: bigint, name: string) {
  const ws = await createCatalogWorkspace(db, name, userId, 'owner');
  await db.users.update({ where: { id: userId }, data: { default_workspace_id: ws.id } });
  return { id: ws.id, name, slug: ws.slug };
}

/** Daftar workspace seorang pengguna, untuk pemilih workspace. */
export async function workspacesOf(userId: bigint) {
  const rows = await prisma.workspace_members.findMany({
    where: { user_id: userId },
    orderBy: { id: 'asc' },
    include: { role_ref: { select: { key: true, name: true } } },
  });
  if (!rows.length) return [];
  const ids = rows.map((r) => r.workspace_id);
  const [wss, counts] = await Promise.all([
    prisma.workspaces.findMany({
      where: { id: { in: ids } },
      include: { plan: { select: { code: true } } },
    }),
    prisma.workspace_members.groupBy({ by: ['workspace_id'], where: { workspace_id: { in: ids } }, _count: { id: true } }),
  ]);
  const ws = new Map(wss.map((w) => [w.id, w]));
  const n = new Map(counts.map((c) => [c.workspace_id, c._count.id]));
  return rows
    .filter((r) => ws.has(r.workspace_id))
    .map((r) => ({
      workspace: ws.get(r.workspace_id)!,
      role: r.role_ref?.key ?? r.role,
      roleName: r.role_ref?.name ?? DEFAULT_ROLE_MAP.get(r.role)?.name ?? r.role,
      members: n.get(r.workspace_id) ?? 1,
    }));
}

/**
 * Workspace bawaan saat permintaan tidak menyebut workspace: users.default_workspace_id bila masih anggota,
 * bila tidak, prioritas owner → admin → member paling awal (dan disimpan sebagai bawaan).
 */
export async function defaultMembership(user: { id: bigint; default_workspace_id?: bigint | null }) {
  if (user.default_workspace_id) {
    const m = await membershipOf(prisma, user.default_workspace_id, user.id);
    if (m) return m;
  }
  const rows = await prisma.workspace_members.findMany({
    where: { user_id: user.id },
    orderBy: [{ id: 'asc' }],
    select: { id: true, workspace_id: true, role: true, role_id: true, project_scoped: true, joined_at: true, role_ref: { select: { key: true } } },
  });
  if (!rows.length) return null;
  const rank = (r: { role: string; role_ref: { key: string } | null }) => {
    const k = r.role_ref?.key ?? r.role;
    return k === 'owner' ? 0 : k === 'admin' ? 1 : 2;
  };
  const chosen = [...rows].sort((a, b) => rank(a) - rank(b))[0];
  if (chosen.workspace_id !== user.default_workspace_id) {
    await prisma.users.update({ where: { id: user.id }, data: { default_workspace_id: chosen.workspace_id } }).catch(() => undefined);
  }
  return chosen;
}

/** Backward-compatible alias. */
export async function primaryMembership(userId: bigint): Promise<{ workspace_id: bigint; role: string; role_id?: bigint | null } | null> {
  const user = await prisma.users.findUnique({ where: { id: userId }, select: { id: true, default_workspace_id: true } });
  if (!user) return null;
  return defaultMembership(user);
}

/**
 * Melepas keanggotaan. Bila tidak tersisa workspace lain, pengguna mendapat workspace pribadi yang bersih;
 * bila workspace bawaannya yang dilepas, bawaannya pindah ke workspace lain yang masih diikuti.
 */
export async function leaveWorkspace(userId: bigint, workspaceId: bigint) {
  await prisma.$transaction(async (tx) => {
    await tx.workspace_members.deleteMany({ where: { workspace_id: workspaceId, user_id: userId } });
    // Keanggotaan proyek ikut dihapus: sisa baris proyek lama tidak boleh terbawa bila diundang lagi.
    await tx.project_members.deleteMany({ where: { user_id: userId, project: { workspace_id: workspaceId } } });
    const user = await tx.users.findUniqueOrThrow({ where: { id: userId } });
    const next = await tx.workspace_members.findFirst({ where: { user_id: userId }, orderBy: { id: 'asc' } });
    if (!next) await createUserWorkspace(tx, userId, `Workspace ${user.name}`);
    else if (user.default_workspace_id === workspaceId) {
      await tx.users.update({ where: { id: userId }, data: { default_workspace_id: next.workspace_id } });
    }
  });
}

export const memberTotal = (workspaceId: bigint) => prisma.workspace_members.count({ where: { workspace_id: workspaceId } });

/** True bila pengguna adalah pemilik workspace (role owner), bukan sekadar admin. */
export async function isWorkspaceOwner(userId: bigint, workspaceId: bigint): Promise<boolean> {
  const membership = await membershipOf(prisma, workspaceId, userId);
  if (!membership) return false;
  const access = await resolveMemberAccess(membership);
  return access.isOwner;
}
