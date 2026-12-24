/**
 * Backfill peran tingkat proyek (idempoten):
 *   - projects.owner_id kosong diisi dari anggota pertama / pembuat tugas pertama / Pemilik workspace.
 *   - baris project_members milik pemilik/pembuat dipastikan menjadi 'manager'.
 *
 *   npm run db:backfill:project-roles
 */
import 'dotenv/config';
import { prisma } from '../src/db';
import { backfillProjectRoles } from '../src/services/projectAccess';

async function main() {
  const res = await backfillProjectRoles();
  console.log('✓ Backfill peran proyek selesai');
  console.log(`  proyek diperiksa      : ${res.projects}`);
  console.log(`  owner_id proyek diisi : ${res.ownersFixed}`);
  console.log(`  manajer dipastikan    : ${res.managersEnsured}`);
}

main()
  .catch((e) => {
    console.error('Backfill peran proyek gagal:', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
