import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { isSuperadminUser } from '../superadmin';

/**
 * Satu akun, banyak workspace (seperti Jira/Slack). Peran disimpan per workspace di tabel memberships.
 * users.workspace_id hanya workspace bawaan (terakhir dipakai), users.role hanya peran platform (superadmin).
 */
export type WorkspaceRole = 'owner' | 'admin' | 'member';
type Db = Prisma.TransactionClient | typeof prisma;

export const MAX_OWNED_WORKSPACES = 10;

/**
 * Peran yang berlaku di satu workspace. Administrator sistem tetap "superadmin" di workspace miliknya sendiri
 * (sama seperti sebelumnya); di workspace orang lain ia mengikuti perannya di sana.
 */
export function effectiveRole(user: { role: string; email: string; email_verified_at: Date | null }, memberRole: string): string {
  return memberRole === 'owner' && isSuperadminUser({ ...user, platform_role: user.role }) ? 'superadmin' : memberRole;
}

export async function membershipOf(db: Db, workspaceId: bigint, userId: bigint) {
  return db.memberships.findUnique({ where: { workspace_id_user_id: { workspace_id: workspaceId, user_id: userId } } });
}

export async function addMember(db: Db, workspaceId: bigint, userId: bigint, role: WorkspaceRole) {
  return db.memberships.upsert({
    where: { workspace_id_user_id: { workspace_id: workspaceId, user_id: userId } },
    create: { workspace_id: workspaceId, user_id: userId, role },
    update: {},
  });
}

/** Workspace baru dengan pengguna sebagai pemilik; dijadikan workspace bawaannya. */
export async function createWorkspace(db: Db, userId: bigint, name: string) {
  const ws = await db.workspaces.create({ data: { name, owner_id: userId } });
  await addMember(db, ws.id, userId, 'owner');
  await db.users.update({ where: { id: userId }, data: { workspace_id: ws.id } });
  return ws;
}

/** Daftar workspace seorang pengguna, untuk pemilih workspace. */
export async function workspacesOf(userId: bigint) {
  const rows = await prisma.memberships.findMany({ where: { user_id: userId }, orderBy: { id: 'asc' } });
  if (!rows.length) return [];
  const ids = rows.map((r) => r.workspace_id);
  const [wss, counts] = await Promise.all([
    prisma.workspaces.findMany({ where: { id: { in: ids } } }),
    prisma.memberships.groupBy({ by: ['workspace_id'], where: { workspace_id: { in: ids } }, _count: { id: true } }),
  ]);
  const ws = new Map(wss.map((w) => [w.id, w]));
  const n = new Map(counts.map((c) => [c.workspace_id, c._count.id]));
  return rows.filter((r) => ws.has(r.workspace_id)).map((r) => ({ workspace: ws.get(r.workspace_id)!, role: r.role as WorkspaceRole, members: n.get(r.workspace_id) ?? 1 }));
}

/**
 * Workspace bawaan saat permintaan tidak menyebut workspace: users.workspace_id bila masih anggota,
 * bila tidak, workspace pertama yang diikutinya (dan disimpan sebagai bawaan). null = tidak punya workspace.
 */
export async function defaultMembership(user: { id: bigint; workspace_id: bigint | null }) {
  if (user.workspace_id) {
    const m = await membershipOf(prisma, user.workspace_id, user.id);
    if (m) return m;
  }
  const first = await prisma.memberships.findFirst({ where: { user_id: user.id }, orderBy: { id: 'asc' } });
  if (first && first.workspace_id !== user.workspace_id) await prisma.users.update({ where: { id: user.id }, data: { workspace_id: first.workspace_id } });
  return first;
}

/**
 * Melepas keanggotaan. Bila tidak tersisa workspace lain, pengguna mendapat workspace pribadi yang bersih;
 * bila workspace bawaannya yang dilepas, bawaannya pindah ke workspace lain yang masih diikuti.
 */
export async function leaveWorkspace(userId: bigint, workspaceId: bigint) {
  await prisma.$transaction(async (tx) => {
    await tx.memberships.deleteMany({ where: { workspace_id: workspaceId, user_id: userId } });
    const user = await tx.users.findUniqueOrThrow({ where: { id: userId } });
    const next = await tx.memberships.findFirst({ where: { user_id: userId }, orderBy: { id: 'asc' } });
    if (!next) await createWorkspace(tx, userId, `Workspace ${user.name}`);
    else if (user.workspace_id === workspaceId) await tx.users.update({ where: { id: userId }, data: { workspace_id: next.workspace_id } });
  });
}

/** Jumlah anggota workspace (untuk batas paket). */
export const memberTotal = (workspaceId: bigint) => prisma.memberships.count({ where: { workspace_id: workspaceId } });

/**
 * Data lama (sebelum ada memberships): setiap akun menjadi anggota workspace bawaannya dengan perannya saat itu.
 * Aman dijalankan berulang kali.
 */
export async function backfillMemberships(): Promise<number> {
  const users = await prisma.users.findMany({ where: { workspace_id: { not: null } }, select: { id: true, workspace_id: true, role: true } });
  const done = await prisma.memberships.createMany({
    data: users.map((u) => ({ workspace_id: u.workspace_id!, user_id: u.id, role: u.role === 'admin' || u.role === 'member' ? u.role : 'owner' })),
    skipDuplicates: true,
  });
  return done.count;
}
