/**
 * Seeder Rampung.
 *
 *   npm run db:seed
 *
 * Membuat katalog paket & modul, pengaturan pembayaran, dan akun Administrator Sistem.
 * Kredensial admin: SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD dari environment.
 * Fallback: admin@rampung.id / RampungAdmin2026!
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db';
import { ensureDefaults, createWorkspace, LABELS } from '../src/services/catalog';
import { primaryMembership } from '../src/services/membership';

async function main() {
  await ensureDefaults();

  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@rampung.id').trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || 'RampungAdmin2026!';

  let admin = await prisma.users.findUnique({ where: { email } });
  if (!admin) {
    admin = await prisma.users.create({
      data: {
        name: 'Administrator Sistem',
        email,
        password: await bcrypt.hash(password, 12),
        email_verified_at: new Date(),
        last_login_at: null,
      },
    });
  } else if (!admin.email_verified_at) {
    admin = await prisma.users.update({ where: { id: admin.id }, data: { email_verified_at: new Date() } });
  }
  await prisma.platform_admins.upsert({
    where: { user_id: admin.id },
    create: { user_id: admin.id, note: 'seeder' },
    update: { revoked_at: null, note: 'seeder' },
  });

  const membership = await primaryMembership(admin.id);
  if (!membership) {
    const ws = await createWorkspace(prisma as any, 'Workspace Administrator', admin.id, 'owner');
    await prisma.workspaces.update({ where: { id: ws.id }, data: { owner_id: admin.id } });
    console.log(`✓ Workspace administrator dibuat: ${ws.slug}`);
  }

  for (const name of LABELS) {
    const membership2 = await primaryMembership(admin.id);
    if (!membership2) break;
    await prisma.task_labels.upsert({
      where: { workspace_id_name: { workspace_id: membership2.workspace_id, name } },
      create: { workspace_id: membership2.workspace_id, name, color: '#0F9D8A' },
      update: {},
    });
  }

  console.log('✓ Katalog paket & modul siap.');
  console.log(`✓ Administrator Sistem: ${email}`);
  if (!process.env.SEED_ADMIN_PASSWORD) console.log('  (kata sandi bawaan: RampungAdmin2026! — ganti lewat env SEED_ADMIN_PASSWORD)');
}

main()
  .catch((e) => {
    console.error('Seeder gagal:', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
