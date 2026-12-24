/**
 * Katalog izin, role bawaan, dan resolusi izin per anggota workspace.
 *
 * Sumber kebenaran izin ada di server (kode di file ini + tabel permissions/roles/role_permissions).
 * Frontend hanya menerima daftar kode izin dari /auth/me dan /sync.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';

export type PermissionCategory = 'view' | 'manage' | 'extra';

export interface PermissionDef {
  code: string;
  page: string;
  pageLabel: string;
  category: PermissionCategory;
  label: string;
  description: string;
}

export const PAGE_LABELS: Record<string, string> = {
  beranda: 'Beranda',
  tugas_saya: 'Tugas Saya',
  inbox: 'Inbox',
  proyek: 'Proyek & Tugas',
  waktu: 'Time Tracking',
  crm: 'CRM',
  keuangan: 'Keuangan',
  sdm: 'SDM',
  anggota: 'Anggota & Peran',
  otomasi: 'Otomasi',
  template: 'Template',
  integrasi: 'Integrasi',
  pengaturan: 'Pengaturan',
  audit: 'Audit & Aktivitas',
};

export const PAGE_ORDER = Object.keys(PAGE_LABELS);

const def = (code: string, category: PermissionCategory, label: string, description: string, page?: string): PermissionDef => {
  const p = page ?? code.split('.')[0];
  return { code, page: p, pageLabel: PAGE_LABELS[p] ?? p, category, label, description };
};

/** Katalog 40 izin. Urutan ini dipakai untuk tampilan matriks di UI. */
export const PERMISSIONS: PermissionDef[] = [
  def('beranda.view', 'view', 'Lihat Beranda', 'Membuka halaman Beranda dan ringkasan workspace.'),
  def('tugas_saya.view', 'view', 'Lihat Tugas Saya', 'Membuka daftar tugas pribadi.'),
  def('inbox.view', 'view', 'Lihat Inbox', 'Membuka kotak notifikasi pribadi.'),

  def('proyek.view', 'view', 'Lihat Proyek & Tugas', 'Melihat daftar proyek, tugas, komentar, dan lampiran.'),
  def('proyek.manage', 'manage', 'Kelola Proyek & Tugas', 'Membuat/mengubah proyek dan tugas, menulis komentar, mengunggah lampiran, serta menghapus tugas/komentar milik sendiri.'),
  def('tugas.delete_any', 'extra', 'Hapus tugas siapa pun', 'Menghapus tugas yang dibuat anggota lain.'),
  def('tugas.move', 'extra', 'Pindahkan tugas antarproyek', 'Memindahkan tugas ke proyek lain.'),
  def('komentar.moderate', 'extra', 'Moderasi komentar', 'Mengubah atau menghapus komentar anggota lain.'),
  def('proyek.delete', 'extra', 'Hapus proyek', 'Menghapus proyek beserta tugas di dalamnya.'),
  def('proyek.portal_manage', 'extra', 'Kelola portal klien', 'Mengaktifkan portal klien dan mengatur tokennya.'),
  def('proyek.manage_members', 'extra', 'Atur anggota proyek', 'Menentukan siapa saja anggota sebuah proyek.'),
  def('proyek.scope_assigned', 'extra', 'Batasi ke proyek yang ditugaskan', 'Hanya melihat proyek tempat pengguna terdaftar sebagai anggota proyek.'),

  def('waktu.view', 'view', 'Lihat Time Tracking', 'Membuka halaman Time Tracking (modul harus aktif).'),
  def('waktu.manage', 'manage', 'Kelola Time Tracking', 'Menjalankan timer dan mencatat waktu milik sendiri.'),
  def('waktu.view_all', 'extra', 'Lihat jam semua anggota', 'Melihat catatan waktu milik anggota lain.'),
  def('waktu.manage_rates', 'extra', 'Atur tarif per jam', 'Mengubah tarif per jam workspace.'),

  def('crm.view', 'view', 'Lihat CRM', 'Melihat klien dan pipeline deal (modul harus aktif).'),
  def('crm.manage', 'manage', 'Kelola CRM', 'Menambah dan mengubah klien serta deal.'),

  def('keuangan.view', 'view', 'Lihat Keuangan', 'Melihat invoice, pengeluaran, dan anggaran (modul harus aktif).'),
  def('keuangan.manage', 'manage', 'Kelola Keuangan', 'Membuat dan mengubah invoice, pengeluaran, serta anggaran.'),
  def('keuangan.mark_paid', 'extra', 'Tandai invoice lunas', 'Mengubah status invoice menjadi lunas.'),

  def('sdm.view', 'view', 'Lihat SDM', 'Membuka halaman SDM dan mengajukan cuti sendiri (modul harus aktif).'),
  def('sdm.manage', 'manage', 'Kelola SDM', 'Mengelola data karyawan, absensi, dan cuti seluruh anggota.'),
  def('cuti.approve', 'extra', 'Setujui cuti', 'Menyetujui atau menolak pengajuan cuti anggota lain.'),

  def('anggota.view', 'view', 'Lihat Anggota', 'Melihat daftar anggota dan peran mereka.'),
  def('anggota.manage', 'manage', 'Kelola Anggota', 'Mengundang anggota, membatalkan undangan, dan mengeluarkan anggota.'),
  def('anggota.role', 'extra', 'Ubah peran anggota', 'Mengganti peran anggota lain di workspace.'),
  def('peran.manage', 'extra', 'Kelola Peran & Akses', 'Membuat, mengubah, dan menghapus peran beserta izinnya.'),

  def('otomasi.view', 'view', 'Lihat Otomasi', 'Membuka daftar aturan otomasi.'),
  def('otomasi.manage', 'manage', 'Kelola Otomasi', 'Membuat, mengubah, dan menghapus aturan otomasi.'),

  def('template.view', 'view', 'Lihat Template', 'Melihat template proyek.'),
  def('template.manage', 'manage', 'Kelola Template', 'Membuat, mengubah, dan menghapus template proyek.'),

  def('integrasi.view', 'view', 'Lihat Integrasi', 'Melihat status integrasi dan log.'),
  def('integrasi.manage', 'manage', 'Kelola Integrasi', 'Mengatur webhook dan pengiriman integrasi.'),
  def('integrasi.send', 'extra', 'Kirim WhatsApp/webhook', 'Mengirim pesan WhatsApp dan menguji pengiriman webhook integrasi.'),

  def('pengaturan.view', 'view', 'Lihat Pengaturan', 'Membuka halaman pengaturan workspace.'),
  def('pengaturan.manage', 'manage', 'Kelola Pengaturan', 'Mengubah profil perusahaan dan identitas workspace.'),
  def('modul.manage', 'extra', 'Kelola Modul', 'Mengaktifkan/menonaktifkan modul bisnis di Toko Modul.'),
  def('langganan.manage', 'extra', 'Kelola Langganan', 'Membeli paket dan mengunggah bukti pembayaran.'),

  def('audit.view', 'view', 'Lihat Audit & Aktivitas', 'Melihat jejak audit tindakan sensitif di workspace.'),
];

export const PERMISSION_CODES: string[] = PERMISSIONS.map((p) => p.code);
const PERMISSION_SET = new Set(PERMISSION_CODES);

export const isPermissionCode = (code: unknown): code is string => typeof code === 'string' && PERMISSION_SET.has(code);

/** Izin halaman yang selalu ditambahkan agar setiap peran punya halaman awal. */
export const ALWAYS_GRANTED = ['beranda.view'];

export interface DefaultRoleDef {
  key: string;
  name: string;
  description: string;
  isOwner?: boolean;
  isSystem: boolean;
  position: number;
  /** 'all' = seluruh katalog; array = kode eksplisit; 'all_except:...' ditangani lewat helper di bawah. */
  permissions: string[] | 'all';
}

const ALL = PERMISSION_CODES;

const ADMIN_EXCLUDED = new Set(['peran.manage', 'modul.manage', 'langganan.manage', 'anggota.role', 'proyek.scope_assigned']);
/** Batasan lingkup proyek bersifat opsional (tidak pernah aktif otomatis, termasuk untuk Pemilik). */
const CONSTRAINT_CODES = new Set(['proyek.scope_assigned']);

export const DEFAULT_ROLES: DefaultRoleDef[] = [
  {
    key: 'owner', name: 'Pemilik', description: 'Pemilik workspace. Akses penuh dan tidak dapat diubah.',
    isOwner: true, isSystem: true, position: 0,
    permissions: ALL.filter((c) => !CONSTRAINT_CODES.has(c)),
  },
  {
    key: 'admin', name: 'Pengelola', description: 'Mengelola operasional harian. Tidak dapat mengubah peran, modul, atau langganan.',
    isSystem: true, position: 1, permissions: ALL.filter((c) => !ADMIN_EXCLUDED.has(c)),
  },
  {
    key: 'member', name: 'Anggota', description: 'Mengerjakan proyek dan tugas, mencatat waktu, serta mengajukan cuti.',
    isSystem: true, position: 2,
    permissions: [
      'beranda.view', 'tugas_saya.view', 'inbox.view',
      'proyek.view', 'proyek.manage', 'tugas.move',
      'waktu.view', 'waktu.manage',
      'sdm.view',
    ],
  },
  {
    key: 'finance', name: 'Keuangan', description: 'Mengelola CRM, invoice, pengeluaran, dan anggaran.',
    isSystem: true, position: 3,
    permissions: [
      'beranda.view', 'inbox.view',
      'proyek.view',
      'crm.view',
      'keuangan.view', 'keuangan.manage', 'keuangan.mark_paid',
      'waktu.view', 'waktu.view_all',
      'sdm.view',
    ],
  },
  {
    key: 'viewer', name: 'Klien', description: 'Hanya melihat proyek yang ditugaskan dan tidak dapat mengubah data.',
    isSystem: true, position: 4,
    permissions: ['beranda.view', 'inbox.view', 'tugas_saya.view', 'proyek.view', 'proyek.scope_assigned'],
  },
];

export const DEFAULT_ROLE_MAP = new Map(DEFAULT_ROLES.map((r) => [r.key, r]));

export function defaultPermissionsOf(key: string): string[] {
  const r = DEFAULT_ROLE_MAP.get(key);
  if (!r) return [];
  return r.permissions === 'all' ? [...ALL] : [...r.permissions];
}

/** Normalisasi daftar izin: hanya kode valid, unik, dan selalu menambahkan beranda.view. */
export function normalizePermissions(codes: unknown): string[] {
  const out = new Set<string>();
  if (Array.isArray(codes)) {
    for (const c of codes) if (isPermissionCode(c)) out.add(c);
  }
  for (const c of ALWAYS_GRANTED) out.add(c);
  return PERMISSION_CODES.filter((c) => out.has(c));
}

/* ─── Sinkronisasi katalog & role bawaan ─── */

export async function ensurePermissionsCatalog(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<void> {
  const existing = await db.permissions.findMany({ select: { code: true, page: true, category: true, label: true, description: true, position: true } });
  const map = new Map(existing.map((p) => [p.code, p]));
  const create: Array<{ code: string; page: string; category: string; label: string; description: string; position: number }> = [];
  for (let i = 0; i < PERMISSIONS.length; i++) {
    const p = PERMISSIONS[i];
    const cur = map.get(p.code);
    if (!cur) {
      create.push({ code: p.code, page: p.page, category: p.category, label: p.label, description: p.description, position: i });
    } else if (cur.page !== p.page || cur.category !== p.category || cur.label !== p.label || cur.description !== p.description || cur.position !== i) {
      await db.permissions.update({
        where: { code: p.code },
        data: { page: p.page, category: p.category, label: p.label, description: p.description, position: i },
      });
    }
  }
  if (create.length) await db.permissions.createMany({ data: create });
}

export type Db = Prisma.TransactionClient | typeof prisma;

/** Pastikan setiap workspace punya kelima role bawaan beserta izinnya (idempoten, hemat query). */
export async function ensureWorkspaceRoles(db: Db, workspaceId: bigint): Promise<Map<string, bigint>> {
  const existing = await db.roles.findMany({
    where: { workspace_id: workspaceId },
    select: { id: true, key: true, name: true, is_system: true },
  });
  const map = new Map(existing.map((r) => [r.key, r.id]));
  const missing = DEFAULT_ROLES.filter((d) => !map.has(d.key));
  // Nama peran bawaan (mis. admin → "Pengelola") selalu mengikuti bawaan terbaru.
  for (const r of existing) {
    if (!r.is_system) continue;
    const def = DEFAULT_ROLE_MAP.get(r.key);
    if (def && r.name !== def.name) {
      await db.roles.update({ where: { id: r.id }, data: { name: def.name } });
    }
  }
  if (!missing.length) return map;

  await db.roles.createMany({
    data: missing.map((def) => ({
      workspace_id: workspaceId,
      key: def.key,
      name: def.name,
      description: def.description,
      is_owner: !!def.isOwner,
      is_system: def.isSystem,
      position: def.position,
    })),
  });
  const created = await db.roles.findMany({
    where: { workspace_id: workspaceId, key: { in: missing.map((d) => d.key) } },
    select: { id: true, key: true },
  });
  const byKey = new Map(created.map((r) => [r.key, r.id]));
  const permRows: Array<{ role_id: bigint; code: string }> = [];
  for (const def of missing) {
    const id = byKey.get(def.key);
    if (!id) continue;
    map.set(def.key, id);
    const codes = def.permissions === 'all' ? ALL : def.permissions;
    for (const code of codes) permRows.push({ role_id: id, code });
  }
  if (permRows.length) {
    try {
      await db.role_permissions.createMany({ data: permRows, skipDuplicates: true });
    } catch {
      // Katalog izin mungkin belum ter-seed di database lama: seed lalu ulangi.
      await ensurePermissionsCatalog(db);
      await db.role_permissions.createMany({ data: permRows, skipDuplicates: true });
    }
  }
  return map;
}

/* ─── Resolusi izin anggota ─── */

const cache = new Map<string, MemberAccess>();

export function clearAuthzCache(): void {
  cache.clear();
}

export interface MemberAccess {
  roleId: bigint | null;
  key: string;
  name: string;
  isOwner: boolean;
  permissions: string[];
}

const LEGACY_KEY: Record<string, string> = { owner: 'owner', admin: 'admin', member: 'member' };

/** Izin efektif seorang anggota workspace berdasarkan role_id (dengan fallback ke enum lama sebelum backfill). */
export async function resolveMemberAccess(
  membership: { workspace_id: bigint; role_id?: bigint | null; role?: string | null },
  db: Db = prisma,
): Promise<MemberAccess> {
  if (membership.role_id) {
    const cacheKey = `${membership.workspace_id}:${membership.role_id}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;
    const role = await db.roles.findUnique({
      where: { id: membership.role_id },
      select: { key: true, name: true, is_owner: true, permissions: { select: { code: true } } },
    });
    if (role) {
      const access: MemberAccess = {
        roleId: membership.role_id,
        key: role.key,
        name: role.name,
        isOwner: role.is_owner,
        permissions: normalizePermissions(role.permissions.map((p) => p.code)),
      };
      cache.set(cacheKey, access);
      return access;
    }
  }
  // Fallback data lama: enum role pada workspace_members.
  const key = LEGACY_KEY[String(membership.role ?? 'member')] ?? 'member';
  const role = await db.roles.findUnique({
    where: { workspace_id_key: { workspace_id: membership.workspace_id, key } },
    select: { id: true, key: true, name: true, is_owner: true, permissions: { select: { code: true } } },
  });
  if (role) {
    const access: MemberAccess = {
      roleId: role.id,
      key: role.key,
      name: role.name,
      isOwner: role.is_owner,
      permissions: normalizePermissions(role.permissions.map((p) => p.code)),
    };
    cache.set(`${membership.workspace_id}:${role.id}`, access);
    return access;
  }
  return {
    roleId: null,
    key,
    name: DEFAULT_ROLE_MAP.get(key)?.name ?? key,
    isOwner: key === 'owner',
    permissions: normalizePermissions(defaultPermissionsOf(key)),
  };
}

export function hasPermission(user: { permissions?: string[] } | null | undefined, code: string): boolean {
  return !!user && Array.isArray(user.permissions) && user.permissions.includes(code);
}

export function hasAnyPermission(user: { permissions?: string[] } | null | undefined, codes: string[]): boolean {
  return codes.some((c) => hasPermission(user, c));
}
