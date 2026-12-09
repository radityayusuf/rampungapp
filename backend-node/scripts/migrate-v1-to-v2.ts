/**
 * Migrasi otomatis database Rampung V1 (skema `main` / tabel `records`) ke V2 (relasional).
 * Aman & idempoten: database kosong dilewati, database V2 dilewati, database V1 dimigrasi utuh.
 *
 *   npm run db:migrate:v2
 *   npm run db:migrate:v2 -- --no-backup
 */
import 'dotenv/config';
import { prisma } from '../src/db';
import { migrateV1ToV2 } from '../src/services/migrateV1ToV2';

(async () => {
  const noBackup = process.argv.includes('--no-backup');
  try {
    const res = await migrateV1ToV2({ backup: !noBackup });
    console.log('[migrate-v1-to-v2] Status:', res.status);
  } finally {
    await prisma.$disconnect();
  }
})().catch((err) => {
  console.error('[migrate-v1-to-v2] GAGAL:', err);
  process.exit(1);
});
