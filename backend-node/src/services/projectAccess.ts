/**
 * Peran tingkat proyek (`project_members.role`).
 *
 * Izin workspace tetap menjadi plafon; peran proyek hanya membatasi di dalam proyek:
 *   - viewer  : hanya baca (tidak bisa mengubah tugas/komentar/proyek).
 *   - member  : mengerjakan tugas & komentar, tetapi tidak mengubah pengaturan/menghapus proyek
 *               atau mengelola anggota proyek.
 *   - manager : boleh mengelola proyek (sesuai izin workspace).
 * Pengguna yang bukan anggota proyek (tidak ada baris project_members) tidak dibatasi peran proyek
 * (mengikuti izin workspace seperti sebelumnya). Pemilik workspace dan pembuat proyek selalu manager.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { hasPermission } from './authz';

type Db = Prisma.TransactionClient | typeof prisma;

export type ProjectRole = 'manager' | 'member' | 'viewer';
export const PROJECT_ROLE_VALUES: ProjectRole[] = ['manager', 'member', 'viewer'];
export const isProjectRole = (v: unknown): v is ProjectRole =>
  v === 'manager' || v === 'member' || v === 'viewer';
export const normalizeProjectRole = (v: unknown): ProjectRole =>
  isProjectRole(v) ? v : 'member';

export interface ProjectAccess {
  projectId: bigint | null;
  exists: boolean;
  /** Peran efektif pada proyek; null = bukan anggota proyek (tidak dibatasi peran proyek). */
  role: ProjectRole | null;
  isWorkspaceOwner: boolean;
  isProjectOwner: boolean;
}

type Actor = { id: bigint; role: string; permissions?: string[] };

export async function projectAccessOf(
  user: Actor,
  workspaceId: bigint,
  projectRid: string,
): Promise<ProjectAccess> {
  const isWorkspaceOwner = user.role === 'owner';
  const empty: ProjectAccess = {
    projectId: null, exists: false, role: null, isWorkspaceOwner, isProjectOwner: false,
  };
  if (!projectRid) return empty;

  const project = await prisma.projects.findFirst({
    where: { workspace_id: workspaceId, rid: projectRid, deleted_at: null },
    select: { id: true, owner_id: true },
  });
  if (!project) return empty;

  const isProjectOwner = project.owner_id === user.id;
  if (isWorkspaceOwner || isProjectOwner) {
    return { projectId: project.id, exists: true, role: 'manager', isWorkspaceOwner, isProjectOwner };
  }
  const member = await prisma.project_members.findUnique({
    where: { project_id_user_id: { project_id: project.id, user_id: user.id } },
    select: { role: true },
  });
  return {
    projectId: project.id,
    exists: true,
    role: member ? normalizeProjectRole(member.role) : null,
    isWorkspaceOwner,
    isProjectOwner,
  };
}

/** Pesan penolakan bila peran proyek melarang aksi; null bila boleh (atau bukan anggota proyek). */
export function projectActionDenied(access: ProjectAccess, need: 'work' | 'manage'): string | null {
  if (!access.exists || access.role === null) return null;
  if (access.role === 'viewer') return 'Anda hanya memiliki akses baca (Penonton) di proyek ini.';
  if (need === 'manage' && access.role !== 'manager') {
    return 'Hanya Manajer proyek yang dapat melakukan tindakan ini.';
  }
  return null;
}

/** Apakah proyek terlihat oleh pengguna (scope_assigned / undangan proyek, bypass pemilik). */
export function projectVisibleTo(
  access: ProjectAccess,
  user: { permissions?: string[]; role?: string; project_scoped?: boolean },
): boolean {
  if (user.role === 'owner') return true;
  const scoped = hasPermission(user, 'proyek.scope_assigned') || user.project_scoped === true;
  if (!scoped) return true;
  if (!access.exists) return false;
  return access.role !== null;
}

/**
 * Terapkan keanggotaan proyek dari undangan. Pengundang menentukan proyek dan peran proyeknya;
 * bila undangan tidak menyebut proyek, tidak ada baris project_members yang dibuat.
 */
export async function applyInviteProject(
  db: Db,
  invite: { workspace_id: bigint; project_id: bigint | null; project_role: unknown },
  userId: bigint,
): Promise<void> {
  if (!invite.project_id) return;
  const project = await db.projects.findFirst({
    where: { id: invite.project_id, workspace_id: invite.workspace_id, deleted_at: null },
    select: { id: true },
  });
  if (!project) return;
  const role = normalizeProjectRole(invite.project_role ?? 'member');
  await db.project_members.upsert({
    where: { project_id_user_id: { project_id: project.id, user_id: userId } },
    create: { project_id: project.id, user_id: userId, role },
    update: { role },
  });
  // Undangan yang menyebut proyek membatasi anggota ke proyek yang ditugaskan (bukan seluruh workspace).
  await db.workspace_members.updateMany({
    where: { workspace_id: invite.workspace_id, user_id: userId },
    data: { project_scoped: true },
  });
}

/**
 * Backfill penanda scope untuk data lama: anggota yang menerima undangan dengan proyek
 * dan bukan pemilik workspace ditandai `project_scoped`. Idempoten.
 */
export async function backfillProjectScopes(): Promise<number> {
  return prisma.$executeRawUnsafe(
    `UPDATE workspace_members wm
       JOIN users u ON u.id = wm.user_id
       JOIN workspace_invitations i ON i.workspace_id = wm.workspace_id AND LOWER(i.email) = LOWER(u.email)
       JOIN workspaces w ON w.id = wm.workspace_id
        SET wm.project_scoped = 1
      WHERE i.accepted_at IS NOT NULL AND i.project_id IS NOT NULL
        AND wm.project_scoped = 0 AND w.owner_id <> wm.user_id`,
  );
}

/**
 * Backfill idempoten peran proyek lama:
 *  - projects.owner_id kosong diisi dari anggota proyek pertama / pembuat tugas pertama / Pemilik workspace.
 *  - baris project_members pemilik/pembuat dipastikan menjadi 'manager'.
 *  - baris anggota lain dibiarkan apa adanya (default 'member').
 */
export async function backfillProjectRoles(): Promise<{ projects: number; ownersFixed: number; managersEnsured: number }> {
  const projects = await prisma.projects.findMany({
    select: { id: true, workspace_id: true, owner_id: true },
  });
  let ownersFixed = 0;
  let managersEnsured = 0;

  for (const project of projects) {
    let ownerId = project.owner_id;
    if (!ownerId) {
      const firstMember = await prisma.project_members.findFirst({
        where: { project_id: project.id },
        orderBy: { id: 'asc' },
        select: { user_id: true },
      });
      const firstTask = firstMember
        ? null
        : await prisma.tasks.findFirst({
          where: { project_id: project.id, created_by: { not: null } },
          orderBy: { id: 'asc' },
          select: { created_by: true },
        });
      const workspace = firstMember || firstTask
        ? null
        : await prisma.workspaces.findUnique({ where: { id: project.workspace_id }, select: { owner_id: true } });
      ownerId = firstMember?.user_id ?? firstTask?.created_by ?? workspace?.owner_id ?? null;
      if (ownerId) {
        await prisma.projects.update({ where: { id: project.id }, data: { owner_id: ownerId } });
        ownersFixed++;
      }
    }
    if (!ownerId) continue;

    const existing = await prisma.project_members.findUnique({
      where: { project_id_user_id: { project_id: project.id, user_id: ownerId } },
      select: { id: true, role: true },
    });
    if (!existing) {
      await prisma.project_members.create({
        data: { project_id: project.id, user_id: ownerId, role: 'manager' },
      }).catch(() => undefined);
      managersEnsured++;
    } else if (existing.role !== 'manager') {
      await prisma.project_members.update({ where: { id: existing.id }, data: { role: 'manager' } });
      managersEnsured++;
    }
  }

  return { projects: projects.length, ownersFixed, managersEnsured };
}
