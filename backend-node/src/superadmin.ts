/**
 * Administrator platform (superadmin) ditentukan oleh tabel `platform_admins`, bukan kolom pada users.
 *
 * `SUPERADMIN_EMAILS` hanya untuk bootstrap: saat pengguna dengan email terverifikasi (Google)
 * yang tercantum di daftar itu login dan belum PERNAH punya baris di platform_admins, sebuah
 * grant dibuat otomatis. Grant yang sudah dicabut tidak dihidupkan lagi oleh env.
 */
import { prisma } from './db';

type Db = typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const adminCache = new Map<string, boolean>();
const CACHE_TTL_MS = 15_000;
const adminCacheAt = new Map<string, number>();

export function clearPlatformAdminCache(userId?: bigint | number): void {
  if (userId === undefined) {
    adminCache.clear();
    adminCacheAt.clear();
    return;
  }
  const k = String(userId);
  adminCache.delete(k);
  adminCacheAt.delete(k);
}

export function superadminEmails(): string[] {
  return (process.env.SUPERADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isBootstrapEmail(email: string, emailVerifiedAt: Date | null): boolean {
  if (!emailVerifiedAt) return false;
  return superadminEmails().includes(email.toLowerCase());
}

/** Apakah pengguna adalah administrator platform aktif (baris platform_admins tanpa revoked_at). */
export async function isPlatformAdmin(userId: bigint | number | null | undefined, db: Db = prisma): Promise<boolean> {
  if (userId === null || userId === undefined) return false;
  const k = String(userId);
  const at = adminCacheAt.get(k);
  if (at && Date.now() - at < CACHE_TTL_MS && adminCache.has(k)) return adminCache.get(k)!;
  const row = await db.platform_admins.findUnique({ where: { user_id: BigInt(userId) }, select: { revoked_at: true } });
  const active = !!row && !row.revoked_at;
  adminCache.set(k, active);
  adminCacheAt.set(k, Date.now());
  return active;
}

/** Buat grant superadmin. Bila sudah pernah ada baris (aktif atau dicabut), tidak ditimpa. */
export async function bootstrapPlatformAdmin(
  user: { id: bigint; email: string; email_verified_at: Date | null },
  db: Db = prisma,
): Promise<boolean> {
  if (!isBootstrapEmail(user.email, user.email_verified_at)) return false;
  const existing = await db.platform_admins.findUnique({ where: { user_id: user.id }, select: { id: true } });
  if (existing) return false;
  await db.platform_admins.create({ data: { user_id: user.id, note: 'bootstrap env' } });
  clearPlatformAdminCache(user.id);
  return true;
}

export async function countActivePlatformAdmins(db: Db = prisma): Promise<number> {
  return db.platform_admins.count({ where: { revoked_at: null } });
}

export async function grantPlatformAdmin(
  userId: bigint,
  grantedBy: bigint | null,
  note: string | null,
  db: Db = prisma,
): Promise<{ created: boolean }> {
  const existing = await db.platform_admins.findUnique({ where: { user_id: userId } });
  if (existing) {
    if (!existing.revoked_at) return { created: false };
    await db.platform_admins.update({
      where: { user_id: userId },
      data: { revoked_at: null, granted_by: grantedBy, granted_at: new Date(), note },
    });
  } else {
    await db.platform_admins.create({ data: { user_id: userId, granted_by: grantedBy, note } });
  }
  clearPlatformAdminCache(userId);
  return { created: true };
}

export async function revokePlatformAdmin(userId: bigint, db: Db = prisma): Promise<boolean> {
  const existing = await db.platform_admins.findUnique({ where: { user_id: userId } });
  if (!existing || existing.revoked_at) return false;
  await db.platform_admins.update({ where: { user_id: userId }, data: { revoked_at: new Date() } });
  clearPlatformAdminCache(userId);
  return true;
}
