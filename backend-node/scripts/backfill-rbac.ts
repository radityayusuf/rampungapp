/**
 * Backfill RBAC (idempoten):
 *   1. Seed katalog izin (tabel permissions).
 *   2. Pastikan setiap workspace punya peran bawaan (roles + role_permissions).
 *   3. Petakan workspace_members.role (enum lama) → role_id.
 *   4. Petakan workspace_invitations.role (enum lama) → role_id.
 *   5. Petakan users.is_superadmin → baris platform_admins.
 *
 * Aman dijalankan berulang kali. Kolom lama tidak dihapus oleh skrip ini.
 *
 *   npm run db:backfill:rbac
 */
import 'dotenv/config';
import { prisma } from '../src/db';
import { clearAuthzCache, ensurePermissionsCatalog, ensureWorkspaceRoles } from '../src/services/authz';
import { backfillProjectRoles } from '../src/services/projectAccess';

const LEGACY_ROLE_KEY: Record<string, string> = { owner: 'owner', admin: 'admin', member: 'member' };

async function main() {
  await ensurePermissionsCatalog();

  const workspaces = await prisma.workspaces.findMany({ select: { id: true, name: true } });
  console.log(`• ${workspaces.length} workspace diperiksa`);
  for (const ws of workspaces) {
    await ensureWorkspaceRoles(prisma, ws.id);
  }

  // workspace_members.role → role_id
  const members = await prisma.workspace_members.findMany({
    where: { role_id: null },
    select: { id: true, workspace_id: true, role: true },
  });
  let membersFixed = 0;
  for (const m of members) {
    const key = LEGACY_ROLE_KEY[String(m.role)] ?? 'member';
    const role = await prisma.roles.findUnique({
      where: { workspace_id_key: { workspace_id: m.workspace_id, key } },
      select: { id: true },
    });
    if (!role) continue;
    await prisma.workspace_members.update({ where: { id: m.id }, data: { role_id: role.id } });
    membersFixed++;
  }

  // invites.role → role_id
  const invites = await prisma.invites.findMany({
    where: { role_id: null },
    select: { id: true, workspace_id: true, role: true },
  });
  let invitesFixed = 0;
  for (const inv of invites) {
    const key = inv.role === 'admin' ? 'admin' : 'member';
    const role = await prisma.roles.findUnique({
      where: { workspace_id_key: { workspace_id: inv.workspace_id, key } },
      select: { id: true },
    });
    if (!role) continue;
    await prisma.invites.update({ where: { id: inv.id }, data: { role_id: role.id } });
    invitesFixed++;
  }

  // users.is_superadmin → platform_admins
  const legacyAdmins = await prisma.users.findMany({ where: { is_superadmin: true }, select: { id: true, email: true } });
  let adminsFixed = 0;
  for (const u of legacyAdmins) {
    const existing = await prisma.platform_admins.findUnique({ where: { user_id: u.id }, select: { id: true } });
    if (existing) continue;
    await prisma.platform_admins.create({ data: { user_id: u.id, note: 'migrasi is_superadmin' } });
    adminsFixed++;
    console.log(`  + Administrator Sistem: ${u.email}`);
  }

  // Peran tingkat proyek: owner_id & baris manager untuk proyek lama.
  const projectBackfill = await backfillProjectRoles();

  clearAuthzCache();
  console.log('✓ Backfill RBAC selesai');
  console.log(`  role bawaan dipastikan untuk ${workspaces.length} workspace`);
  console.log(`  anggota dipetakan ke role_id : ${membersFixed}`);
  console.log(`  undangan dipetakan ke role_id: ${invitesFixed}`);
  console.log(`  superadmin dipindahkan        : ${adminsFixed}`);
  console.log(`  proyek diperiksa              : ${projectBackfill.projects}`);
  console.log(`  owner_id proyek diisi         : ${projectBackfill.ownersFixed}`);
  console.log(`  manajer proyek dipastikan     : ${projectBackfill.managersEnsured}`);

  const remaining = {
    members: await prisma.workspace_members.count({ where: { role_id: null } }),
    invites: await prisma.invites.count({ where: { role_id: null } }),
  };
  if (remaining.members || remaining.invites) {
    console.warn(`! Masih ada data tanpa role_id: ${remaining.members} anggota, ${remaining.invites} undangan (akan memakai fallback enum lama).`);
  }
}

main()
  .catch((e) => {
    console.error('Backfill RBAC gagal:', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
