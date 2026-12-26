import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { prisma } from '../db';
import { ensureDefaults } from './catalog';
import { PERMISSION_CODES, ensureWorkspaceRoles } from './authz';
import { applyChange, slugify } from '../store/translate';
import { PaymentSettings, savePaymentSettings } from './paymentSettings';
import { parsePlanConfig, savePlanConfig } from './planConfig';
import type { AuthenticatedUser } from '../types';

const V1_CORE_TABLES = [
  'users',
  'workspaces',
  'memberships',
  'invites',
  'api_tokens',
  'password_reset_tokens',
  'records',
  'uploads',
  'payments',
  'platform_settings',
] as const;

const LARAVEL_LEGACY_TABLES = [
  'cache',
  'cache_locks',
  'failed_jobs',
  'job_batches',
  'jobs',
  'migrations',
  'sessions',
] as const;

const BACKUP_PREFIX = '_v1_';

export interface MigrateOptions {
  backup?: boolean;
  schemaPath?: string;
  logger?: (msg: string) => void;
}

export interface MigrateResult {
  status: 'empty' | 'already_v2' | 'migrated';
  backupPath?: string;
  summary?: Record<string, number>;
}

const PLAN_MAP: Record<string, 'free' | 'pro' | 'business' | 'enterprise'> = {
  gratis: 'free',
  free: 'free',
  pro: 'pro',
  bisnis: 'business',
  business: 'business',
  enterprise: 'enterprise',
};

const VALID_PAYMENT_STATUS = new Set(['pending', 'submitted', 'approved', 'paid', 'rejected', 'expired']);

async function currentDatabase(): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<Array<{ db: string }>>('SELECT DATABASE() AS db');
  const db = rows[0]?.db;
  if (!db) throw new Error('Tidak dapat mendeteksi nama database aktif (DATABASE()).');
  return db;
}

async function listTables(dbName: string): Promise<Set<string>> {
  const rows = await prisma.$queryRawUnsafe<Array<{ TABLE_NAME: string }>>(
    'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ?',
    dbName
  );
  return new Set(rows.map((r) => r.TABLE_NAME));
}

async function listColumns(dbName: string, tableName: string): Promise<Set<string>> {
  const rows = await prisma.$queryRawUnsafe<Array<{ COLUMN_NAME: string }>>(
    'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
    dbName,
    tableName
  );
  return new Set(rows.map((r) => r.COLUMN_NAME));
}

function parseJsonSafe<T = any>(raw: unknown): T | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function toDate(v: unknown, fallback?: Date): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? (fallback ?? null) : v;
  if (typeof v === 'string' && v.trim()) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return fallback ?? null;
}

function numId(v: unknown): bigint | null {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return BigInt(v);
  if (typeof v === 'string') {
    const m = /^u?(\d+)$/.exec(v.trim());
    if (m) return BigInt(m[1]);
  }
  return null;
}

function sanitizeRecordUserRefs(
  data: Record<string, any>,
  validUsers: Set<bigint>,
  fallbackUserId: bigint | null
): Record<string, any> {
  const clone = { ...data };
  const fixNullable = (k: string) => {
    if (clone[k] === undefined || clone[k] === null) return;
    const uid = numId(clone[k]);
    if (!uid || !validUsers.has(uid)) clone[k] = null;
  };
  const fixRequired = (k: string) => {
    if (clone[k] === undefined || clone[k] === null) return;
    const uid = numId(clone[k]);
    if (!uid || !validUsers.has(uid)) clone[k] = fallbackUserId ? String(fallbackUserId) : null;
  };

  fixNullable('assigneeId');
  fixNullable('actorId');
  fixNullable('createdBy');
  fixRequired('userId');

  if (Array.isArray(clone.memberIds)) {
    clone.memberIds = clone.memberIds.filter((id: unknown) => {
      const uid = numId(id);
      return uid !== null && validUsers.has(uid);
    });
  }
  if (Array.isArray(clone.watcherIds)) {
    clone.watcherIds = clone.watcherIds.filter((id: unknown) => {
      const uid = numId(id);
      return uid !== null && validUsers.has(uid);
    });
  }
  return clone;
}

function generateV2SqlStatements(schemaPath: string): string[] {
  const prismaEntry = require.resolve('prisma/build/index.js');
  const sql = execFileSync(
    process.execPath,
    [prismaEntry, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', schemaPath, '--script'],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((stmt) =>
      stmt
        .split(/\r?\n/)
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
        .trim()
    )
    .filter(Boolean);
}

function inferMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.pdf') return 'application/pdf';
  return 'image/jpeg';
}

export async function migrateV1ToV2(opts: MigrateOptions = {}): Promise<MigrateResult> {
  const log = opts.logger ?? ((msg: string) => console.log(`[migrate-v1-to-v2] ${msg}`));
  const schemaPath = opts.schemaPath ?? path.resolve(__dirname, '../../prisma/schema.prisma');
  const dbName = await currentDatabase();
  let tables = await listTables(dbName);

  const hasBackupSource = tables.has(`${BACKUP_PREFIX}users`) || tables.has(`${BACKUP_PREFIX}workspaces`);

  // 1. Database kosong (instalasi baru): biarkan prisma db push membuat skema V2.
  if (!tables.has('users') && !hasBackupSource) {
    log('Database masih kosong; tidak ada data V1 untuk dimigrasi.');
    return { status: 'empty' };
  }

  // 2. Cek apakah sudah skema V2 penuh (tanpa sisa _v1_* maupun records V1).
  if (tables.has('users') && tables.has('workspaces') && !tables.has('records') && !hasBackupSource) {
    const userCols = await listColumns(dbName, 'users');
    const wsCols = await listColumns(dbName, 'workspaces');
    if (userCols.has('password_hash') && wsCols.has('plan_id')) {
      await ensureDefaults();
      log('Database sudah menggunakan skema V2.');
      return { status: 'already_v2' };
    }
  }

  log('Terdeteksi database V1 (atau pemulihan migrasi tertunda). Memulai migrasi aman ke skema V2...');

  // 3. Jika terjadi kegagalan di tengah migrasi sebelumnya (sumber _v1_* sudah ada), bersihkan tabel non-_v1_* sisa percobaan gagal.
  if (hasBackupSource) {
    log('Melanjutkan pemulihan dari tabel cadangan _v1_*...');
    await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const t of tables) {
        if (!t.startsWith(BACKUP_PREFIX)) {
          await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS \`${t}\``);
        }
      }
    } finally {
      await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
    }
  } else {
    // Pindahkan tabel V1 + tabel lama Laravel ke _v1_* (non-destruktif).
    await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const t of [...V1_CORE_TABLES, ...LARAVEL_LEGACY_TABLES]) {
        if (tables.has(t) && !tables.has(`${BACKUP_PREFIX}${t}`)) {
          await prisma.$executeRawUnsafe(`RENAME TABLE \`${t}\` TO \`${BACKUP_PREFIX}${t}\``);
        }
      }
    } finally {
      await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
    }
  }

  tables = await listTables(dbName);

  // 4. Simpan cadangan JSON sebelum menulis ulang tabel (opsional, bawaan aktif).
  let backupPath: string | undefined;
  if (opts.backup !== false) {
    const dump: Record<string, unknown[]> = {};
    for (const t of V1_CORE_TABLES) {
      const vt = `${BACKUP_PREFIX}${t}`;
      if (tables.has(vt)) {
        dump[t] = await prisma.$queryRawUnsafe<any[]>(`SELECT * FROM \`${vt}\``);
      }
    }
    const backupDir = path.resolve(__dirname, '../../uploads');
    fs.mkdirSync(backupDir, { recursive: true });
    backupPath = path.join(backupDir, `_v1_backup_${Date.now()}.json`);
    fs.writeFileSync(
      backupPath,
      JSON.stringify(dump, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2),
      'utf8'
    );
    log(`Cadangan JSON V1 tersimpan di ${backupPath}`);
  }

  // 5. Bangun seluruh tabel V2 langsung dari schema.prisma saat ini.
  const ddlStatements = generateV2SqlStatements(schemaPath);
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const stmt of ddlStatements) {
      await prisma.$executeRawUnsafe(stmt);
    }
  } finally {
    await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  }

  await ensureDefaults();
  const plans = await prisma.plans.findMany({ select: { id: true, code: true } });
  const planIdByCode = new Map(plans.map((p) => [p.code, p.id]));
  const freePlanId = planIdByCode.get('free');
  if (!freePlanId) throw new Error('Data bawaan tabel plans tidak ditemukan setelah ensureDefaults().');

  const readV1 = async (name: string): Promise<any[]> => {
    const vt = `${BACKUP_PREFIX}${name}`;
    return tables.has(vt) ? prisma.$queryRawUnsafe<any[]>(`SELECT * FROM \`${vt}\``) : [];
  };

  // 6. Migrasi Users (pertahankan ID asli).
  const v1Users = await readV1('users');
  const validUserIds = new Set<bigint>();
  const v1UserWorkspaceHint = new Map<bigint, { wsId: bigint | null; role: string }>();

  for (const u of v1Users) {
    const id = BigInt(u.id);
    const oldRole = String(u.role || 'member').toLowerCase();
    const isSuperadmin = Boolean(u.is_superadmin) || oldRole === 'superadmin';
    const email = String(u.email || `user-${id}@rampung.local`).trim().toLowerCase().slice(0, 190);
    await prisma.users.create({
      data: {
        id,
        name: String(u.name || 'Pengguna').slice(0, 120),
        email,
        password: String(u.password_hash ?? u.password ?? ''),
        google_id: u.google_id ? String(u.google_id).slice(0, 190) : null,
        email_verified_at: toDate(u.email_verified_at),
        is_superadmin: isSuperadmin,
        last_login_at: toDate(u.last_login_at),
        phone: u.phone ? String(u.phone).slice(0, 40) : null,
        title: u.title ? String(u.title).slice(0, 120) : null,
        avatar_color: u.avatar_color ? String(u.avatar_color).slice(0, 20) : null,
        avatar_url: u.avatar_url ? String(u.avatar_url).slice(0, 500) : null,
        default_workspace_id: null,
        created_at: toDate(u.created_at, new Date())!,
        updated_at: toDate(u.updated_at, new Date())!,
      },
    });
    if (isSuperadmin) {
      await prisma.platform_admins.upsert({
        where: { user_id: id },
        create: { user_id: id, note: 'migrasi v1' },
        update: {},
      });
    }
    validUserIds.add(id);
    v1UserWorkspaceHint.set(id, {
      wsId: u.default_workspace_id ? BigInt(u.default_workspace_id) : u.workspace_id ? BigInt(u.workspace_id) : null,
      role: oldRole,
    });
  }

  const firstSuperadminId = v1Users.find((u) => Boolean(u.is_superadmin) || String(u.role || '').toLowerCase() === 'superadmin')?.id;
  const fallbackActorId = firstSuperadminId !== undefined
    ? BigInt(firstSuperadminId)
    : validUserIds.size > 0
      ? Array.from(validUserIds)[0]
      : null;

  const v1Memberships = await readV1('memberships');
  const v1Uploads = await readV1('uploads');

  // Hitung penggunaan penyimpanan per workspace dari uploads.
  const storageByWs = new Map<bigint, bigint>();
  for (const up of v1Uploads) {
    const wsId = BigInt(up.workspace_id);
    storageByWs.set(wsId, (storageByWs.get(wsId) ?? 0n) + BigInt(up.size ?? 0));
  }

  // 7. Migrasi Workspaces (pertahankan ID asli, pastikan owner_id valid & slug unik).
  const v1Workspaces = await readV1('workspaces');
  const validWsIds = new Set<bigint>();
  const wsNameMap = new Map<bigint, string>();
  const wsPlanMap = new Map<bigint, bigint>();
  const wsRoles = new Map<bigint, Map<string, bigint>>();
  const usedSlugs = new Set<string>();

  for (const ws of v1Workspaces) {
    const id = BigInt(ws.id);
    let ownerId = ws.owner_id != null && validUserIds.has(BigInt(ws.owner_id)) ? BigInt(ws.owner_id) : null;
    if (!ownerId) {
      const mOwner = v1Memberships.find(
        (m) => BigInt(m.workspace_id) === id && String(m.role).toLowerCase() === 'owner' && validUserIds.has(BigInt(m.user_id))
      );
      if (mOwner) ownerId = BigInt(mOwner.user_id);
    }
    if (!ownerId) {
      const uInWs = v1Users.find((u) => u.workspace_id != null && BigInt(u.workspace_id) === id && validUserIds.has(BigInt(u.id)));
      if (uInWs) ownerId = BigInt(uInWs.id);
    }
    if (!ownerId) ownerId = fallbackActorId;
    if (!ownerId) continue;

    const baseSlug = slugify(String(ws.name || `workspace-${id}`)) || `workspace-${id}`;
    let slug = baseSlug.slice(0, 140);
    if (usedSlugs.has(slug)) {
      slug = `${baseSlug.slice(0, 120)}-${id}`;
      let n = 2;
      while (usedSlugs.has(slug)) slug = `${baseSlug.slice(0, 115)}-${id}-${n++}`;
    }
    usedSlugs.add(slug);

    const mappedCode = PLAN_MAP[String(ws.plan || 'gratis').toLowerCase()] ?? 'free';
    const planId = planIdByCode.get(mappedCode) ?? freePlanId;
    const trialUsedAt = ws.trial_used ? toDate(ws.created_at, new Date()) : null;
    const name = String(ws.name || `Workspace ${id}`).slice(0, 150);

    await prisma.workspaces.create({
      data: {
        id,
        name,
        slug,
        owner_id: ownerId,
        plan_id: planId,
        plan_until: toDate(ws.plan_until),
        trial_used_at: trialUsedAt,
        rev: BigInt(ws.rev ?? 0),
        storage_used_bytes: storageByWs.get(id) ?? 0n,
        created_at: toDate(ws.created_at, new Date())!,
        updated_at: toDate(ws.updated_at, new Date())!,
      },
    });
    validWsIds.add(id);
    wsNameMap.set(id, name);
    wsPlanMap.set(id, planId);
    wsRoles.set(id, await ensureWorkspaceRoles(prisma, id));
  }

  // 8. Migrasi Workspace Memberships & default_workspace_id pengguna.
  const memberKeySet = new Set<string>();
  const userWorkspaces = new Map<bigint, bigint[]>();

  const addWsMember = async (wsId: bigint, userId: bigint, rawRole: string, joinedAt?: Date | null) => {
    if (!validWsIds.has(wsId) || !validUserIds.has(userId)) return;
    const key = `${wsId}:${userId}`;
    if (memberKeySet.has(key)) return;
    const r = rawRole.toLowerCase();
    const role: 'owner' | 'admin' | 'member' = r === 'owner' ? 'owner' : r === 'admin' || r === 'superadmin' ? 'admin' : 'member';
    let roles = wsRoles.get(wsId);
    if (!roles) {
      roles = await ensureWorkspaceRoles(prisma, wsId);
      wsRoles.set(wsId, roles);
    }
    await prisma.workspace_members.create({
      data: {
        workspace_id: wsId,
        user_id: userId,
        role,
        role_id: roles.get(role) ?? null,
        joined_at: joinedAt ?? new Date(),
      },
    });
    memberKeySet.add(key);
    const list = userWorkspaces.get(userId) ?? [];
    list.push(wsId);
    userWorkspaces.set(userId, list);
  };

  for (const m of v1Memberships) {
    await addWsMember(BigInt(m.workspace_id), BigInt(m.user_id), String(m.role || 'member'), toDate(m.created_at));
  }
  for (const u of v1Users) {
    if (u.workspace_id != null) {
      await addWsMember(BigInt(u.workspace_id), BigInt(u.id), String(u.role || 'member'), toDate(u.created_at));
    }
  }
  for (const ws of v1Workspaces) {
    const id = BigInt(ws.id);
    if (!validWsIds.has(id)) continue;
    const createdWs = await prisma.workspaces.findUnique({ where: { id }, select: { owner_id: true, created_at: true } });
    if (createdWs) await addWsMember(id, createdWs.owner_id, 'owner', createdWs.created_at);
  }

  for (const uid of validUserIds) {
    const wsList = userWorkspaces.get(uid) ?? [];
    const hint = v1UserWorkspaceHint.get(uid)?.wsId ?? null;
    const chosen = hint && wsList.some((w) => w === hint) ? hint : (wsList[0] ?? null);
    if (chosen) {
      await prisma.users.update({ where: { id: uid }, data: { default_workspace_id: chosen } });
    }
  }

  // 9. Migrasi Invites -> workspace_invitations.
  const v1Invites = await readV1('invites');
  for (const inv of v1Invites) {
    const wsId = BigInt(inv.workspace_id);
    if (!validWsIds.has(wsId)) continue;
    const createdAt = toDate(inv.created_at, new Date())!;
    const expiresAt = toDate(inv.expires_at) ?? new Date(createdAt.getTime() + 7 * 24 * 60 * 60 * 1000);
    const invitedBy = inv.invited_by != null && validUserIds.has(BigInt(inv.invited_by)) ? BigInt(inv.invited_by) : null;
    await prisma.invites.create({
      data: {
        id: BigInt(inv.id),
        workspace_id: wsId,
        email: String(inv.email || '').slice(0, 190),
        role: String(inv.role).toLowerCase() === 'admin' ? 'admin' : 'member',
        token: String(inv.token).slice(0, 64),
        invited_by: invitedBy,
        expires_at: expiresAt,
        accepted_at: toDate(inv.accepted_at),
        created_at: createdAt,
        updated_at: toDate(inv.updated_at, createdAt)!,
      },
    });
  }

  // 10. Migrasi API Tokens -> personal_access_tokens.
  const v1Tokens = await readV1('api_tokens');
  for (const tok of v1Tokens) {
    const userId = BigInt(tok.user_id);
    if (!validUserIds.has(userId)) continue;
    await prisma.api_tokens.create({
      data: {
        id: BigInt(tok.id),
        user_id: userId,
        name: tok.name ? String(tok.name).slice(0, 120) : null,
        token_hash: String(tok.token_hash).slice(0, 255),
        last_used_at: toDate(tok.last_used_at),
        expires_at: toDate(tok.expires_at),
        created_at: toDate(tok.created_at, new Date())!,
        updated_at: toDate(tok.updated_at, new Date())!,
      },
    });
  }

  // 11. Migrasi Password Reset Tokens.
  const v1Resets = await readV1('password_reset_tokens');
  for (const prt of v1Resets) {
    const createdAt = toDate(prt.created_at, new Date())!;
    const expiresAt = toDate(prt.expires_at) ?? new Date(createdAt.getTime() + 60 * 60 * 1000);
    await prisma.password_reset_tokens.create({
      data: {
        email: String(prt.email).slice(0, 190),
        token: String(prt.token_hash ?? prt.token ?? '').slice(0, 255),
        created_at: createdAt,
        expires_at: expiresAt,
        used_at: toDate(prt.used_at),
      },
    });
  }

  // 12. Migrasi Uploads -> task_attachments.
  let migratedUploads = 0;
  for (const up of v1Uploads) {
    const wsId = BigInt(up.workspace_id);
    if (!validWsIds.has(wsId)) continue;
    const uploadedBy = up.uploaded_by != null && validUserIds.has(BigInt(up.uploaded_by)) ? BigInt(up.uploaded_by) : null;
    await prisma.uploads.create({
      data: {
        id: BigInt(up.id),
        workspace_id: wsId,
        original_name: String(up.original_name || 'file').slice(0, 255),
        stored_name: String(up.stored_name || '').slice(0, 500),
        mime_type: String(up.mime_type || 'application/octet-stream').slice(0, 120),
        size: BigInt(up.size ?? 0),
        uploaded_by: uploadedBy,
        created_at: toDate(up.created_at, new Date())!,
      },
    });
    migratedUploads++;
  }

  // 13. Migrasi Platform Settings -> system_settings + payment_settings + plans.
  const v1Settings = await readV1('platform_settings');
  for (const s of v1Settings) {
    const key = String(s.key);
    const value = String(s.value_json ?? s.value ?? '');
    const updatedBy = s.updated_by != null && validUserIds.has(BigInt(s.updated_by)) ? BigInt(s.updated_by) : fallbackActorId;

    if (key === 'payment') {
      const parsed = parseJsonSafe<PaymentSettings>(value);
      if (parsed && typeof parsed === 'object' && updatedBy) {
        await savePaymentSettings(
          {
            accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
            qrisImage: typeof parsed.qrisImage === 'string' ? parsed.qrisImage : null,
            qrisName: typeof parsed.qrisName === 'string' ? parsed.qrisName : '',
            instructions: typeof parsed.instructions === 'string' ? parsed.instructions : '',
            uniqueCode: parsed.uniqueCode !== false,
          },
          updatedBy
        );
      }
      // Jangan salin base64 qrisImage yang besar ke system_settings.value_json (kolom TEXT maks 64 KB).
      continue;
    }

    await prisma.platform_settings.upsert({
      where: { key },
      create: { key, value, updated_by: updatedBy ?? null, updated_at: toDate(s.updated_at, new Date())! },
      update: { value, updated_by: updatedBy ?? null, updated_at: toDate(s.updated_at, new Date())! },
    });

    if (key === 'plans' && updatedBy) {
      const raw = parseJsonSafe(value);
      if (raw) {
        const parsed = parsePlanConfig(raw);
        if (!('error' in parsed)) {
          await savePlanConfig(parsed.value, updatedBy);
        }
      }
    }
  }

  // 14. Migrasi Payments -> billing_orders + payment_proofs.
  const v1Payments = await readV1('payments');
  const proofsDir = path.resolve(__dirname, '../../uploads/proofs');
  let migratedPayments = 0;

  for (const p of v1Payments) {
    const wsId = BigInt(p.workspace_id);
    if (!validWsIds.has(wsId)) continue;
    const id = BigInt(p.id);
    const meta = parseJsonSafe<Record<string, any>>(p.meta);
    const metaPlan = typeof meta?.plan === 'string' ? PLAN_MAP[meta.plan.toLowerCase()] : undefined;
    const planId = (metaPlan ? planIdByCode.get(metaPlan) : undefined) ?? wsPlanMap.get(wsId) ?? freePlanId;
    const billingCycle = meta?.period === 'yearly' ? 'yearly' : 'monthly';
    const months = typeof meta?.months === 'number' && meta.months > 0 ? Math.floor(meta.months) : billingCycle === 'yearly' ? 12 : 1;
    const rawStatus = String(p.status || 'pending').toLowerCase();
    const status = VALID_PAYMENT_STATUS.has(rawStatus) ? (rawStatus as any) : 'pending';
    const createdAt = toDate(p.created_at, new Date())!;
    const createdBy = p.created_by != null && validUserIds.has(BigInt(p.created_by)) ? BigInt(p.created_by) : null;
    const reviewedBy = p.reviewed_by != null && validUserIds.has(BigInt(p.reviewed_by)) ? BigInt(p.reviewed_by) : null;

    await prisma.payments.create({
      data: {
        id,
        workspace_id: wsId,
        plan_id: planId,
        billing_cycle: billingCycle,
        months,
        invoice_rid: String(p.invoice_rid || '').slice(0, 100),
        order_id: String(p.order_id || `ORD-MIG-${id}`).slice(0, 50),
        base_amount: Number(p.base_amount ?? p.amount ?? 0),
        unique_code: Math.max(0, Math.min(65535, Number(p.unique_code ?? 0))),
        amount: Number(p.amount ?? 0),
        status,
        kind: String(p.kind || 'invoice').slice(0, 16),
        meta: typeof p.meta === 'string' ? p.meta : p.meta ? JSON.stringify(p.meta) : null,
        proof_file: p.proof_file ? String(p.proof_file).slice(0, 100) : null,
        proof_name: p.proof_name ? String(p.proof_name).slice(0, 255) : null,
        submitted_at: toDate(p.submitted_at),
        reviewed_by: reviewedBy,
        reviewed_at: toDate(p.reviewed_at),
        review_note: p.review_note ? String(p.review_note).slice(0, 500) : null,
        expires_at: toDate(p.expires_at) ?? new Date(createdAt.getTime() + 24 * 60 * 60 * 1000),
        paid_at: toDate(p.paid_at),
        created_by: createdBy,
        created_at: createdAt,
        updated_at: toDate(p.updated_at, createdAt)!,
      },
    });
    migratedPayments++;

    if (p.proof_file) {
      const fileName = path.basename(String(p.proof_file));
      const fullProofPath = path.join(proofsDir, fileName);
      const sizeBytes = fs.existsSync(fullProofPath) ? BigInt(fs.statSync(fullProofPath).size) : 0n;
      await prisma.payment_proofs.create({
        data: {
          order_id: id,
          file_path: fileName,
          mime: inferMime(fileName),
          size_bytes: sizeBytes,
          uploaded_by: createdBy,
          verified_by: reviewedBy,
          verified_at: toDate(p.reviewed_at),
          rejection_reason: status === 'rejected' ? (p.review_note ? String(p.review_note) : null) : null,
        },
      });
    }
  }

  // 15. Migrasi Records JSON V1 -> tabel relasional V2 via applyChange dalam urutan dependensi.
  const v1Records = await readV1('records');
  const ORDER: string[] = [
    'workspace',
    'members',
    'spaces',
    'clients',
    'projects',
    'tasks',
    'comments',
    'activities',
    'notifications',
    'timeEntries',
    'deals',
    'invoices',
    'expenses',
    'attendances',
    'leaves',
    'automations',
  ];

  const byCollection = new Map<string, any[]>();
  const automationRuns: any[] = [];
  const sourceDomainCounts: Record<string, number> = {};

  for (const rec of v1Records) {
    const wsId = BigInt(rec.workspace_id);
    if (!validWsIds.has(wsId)) continue;
    const col = String(rec.collection);
    if (col === 'automationRuns') {
      automationRuns.push(rec);
      continue;
    }
    if (!ORDER.includes(col)) continue;
    const list = byCollection.get(col) ?? [];
    list.push(rec);
    byCollection.set(col, list);
    sourceDomainCounts[col] = (sourceDomainCounts[col] ?? 0) + 1;
  }

  const wsOwnerMap = new Map<bigint, bigint>();
  const allMigratedWorkspaces = await prisma.workspaces.findMany({ select: { id: true, owner_id: true } });
  for (const w of allMigratedWorkspaces) wsOwnerMap.set(w.id, w.owner_id);

  const actorForWs = (wsId: bigint): AuthenticatedUser => {
    const ownerId = wsOwnerMap.get(wsId) ?? fallbackActorId ?? 0n;
    return {
      id: ownerId,
      name: 'Migrasi V1',
      email: 'migrasi@rampung.local',
      email_verified_at: new Date(),
      is_superadmin: true,
      workspace_id: wsId,
      role: 'owner',
      permissions: [...PERMISSION_CODES],
      workspace: { id: wsId, name: wsNameMap.get(wsId) ?? `Workspace ${wsId}`, rev: 0n },
    };
  };

  const pendingTaskDeps: Array<{ wsId: bigint; rid: string; deps: unknown[] }> = [];

  for (const col of ORDER) {
    const rows = byCollection.get(col) ?? [];
    for (const rec of rows) {
      const wsId = BigInt(rec.workspace_id);
      const rid = String(rec.rid);
      const parsed = parseJsonSafe<Record<string, any>>(rec.data);
      if (!parsed) continue;
      const actor = actorForWs(wsId);
      const safeData = sanitizeRecordUserRefs(parsed, validUserIds, actor.id);

      if (col === 'workspace' && !safeData.name) {
        safeData.name = wsNameMap.get(wsId) ?? `Workspace ${wsId}`;
      }
      if (col === 'projects' && safeData.clientPortalEnabled === undefined && safeData.portalEnabled !== undefined) {
        safeData.clientPortalEnabled = safeData.portalEnabled;
      }

      if (col === 'members') {
        const uid = numId(rid) ?? numId(safeData.id);
        if (uid && !validUserIds.has(uid)) {
          // Pengguna sudah dihapus: simpan sebagai member_snapshot agar riwayat tetap utuh.
          await prisma.member_snapshots.upsert({
            where: { workspace_id_rid: { workspace_id: wsId, rid } },
            create: {
              workspace_id: wsId,
              rid,
              name: typeof safeData.name === 'string' ? safeData.name.slice(0, 120) : 'Anggota',
              email: typeof safeData.email === 'string' ? safeData.email.slice(0, 190) : null,
              role: typeof safeData.role === 'string' ? safeData.role.slice(0, 30) : 'member',
              phone: typeof safeData.phone === 'string' ? safeData.phone.slice(0, 40) : null,
              title: typeof safeData.title === 'string' ? safeData.title.slice(0, 120) : null,
              color: typeof safeData.color === 'string' ? safeData.color.slice(0, 20) : null,
              avatar_url: typeof safeData.avatarUrl === 'string' ? safeData.avatarUrl.slice(0, 500) : null,
            },
            update: {},
          });
          continue;
        }
        await prisma.$transaction((tx) => applyChange(tx, wsId, actor, col, rid, safeData));
        if (uid && typeof safeData.color === 'string') {
          await prisma.users.update({ where: { id: uid }, data: { avatar_color: safeData.color.slice(0, 20) } });
        }
        continue;
      }

      if (col === 'tasks' && Array.isArray(safeData.dependencies) && safeData.dependencies.length > 0) {
        pendingTaskDeps.push({ wsId, rid, deps: safeData.dependencies });
      }

      await prisma.$transaction((tx) => applyChange(tx, wsId, actor, col, rid, safeData));
    }
  }

  // Pass 2 untuk dependensi tugas: pastikan task yang dibuat lebih akhir sudah ada.
  for (const item of pendingTaskDeps) {
    const task = await prisma.tasks.findFirst({ where: { workspace_id: item.wsId, rid: item.rid }, select: { id: true } });
    if (!task) continue;
    for (const depRid of item.deps) {
      if (typeof depRid !== 'string') continue;
      const dep = await prisma.tasks.findFirst({ where: { workspace_id: item.wsId, rid: depRid }, select: { id: true } });
      if (dep && dep.id !== task.id) {
        await prisma.task_dependencies
          .create({ data: { task_id: task.id, depends_on_task_id: dep.id } })
          .catch(() => undefined);
      }
    }
  }

  // Migrasi penanda automationRuns internal V1.
  for (const run of automationRuns) {
    const wsId = BigInt(run.workspace_id);
    if (!validWsIds.has(wsId)) continue;
    await prisma.automation_runs
      .create({
        data: {
          workspace_id: wsId,
          run_key: String(run.rid).slice(0, 64),
          created_at: toDate(run.created_at, new Date())!,
        },
      })
      .catch(() => undefined);
  }

  // 16. Verifikasi integritas jumlah baris sebelum membersihkan tabel cadangan _v1_*.
  const counts = {
    users: await prisma.users.count(),
    workspaces: await prisma.workspaces.count(),
    payments: await prisma.payments.count(),
    uploads: await prisma.uploads.count(),
    projects: await prisma.projects.count(),
    tasks: await prisma.tasks.count({ where: { parent_task_id: null } }),
    clients: await prisma.clients.count(),
    invoices: await prisma.invoices.count(),
  };

  if (counts.users < validUserIds.size) {
    throw new Error(`Verifikasi gagal: jumlah users (${counts.users}) < sumber (${validUserIds.size}). Tabel _v1_* dipertahankan.`);
  }
  if (counts.workspaces < validWsIds.size) {
    throw new Error(`Verifikasi gagal: jumlah workspaces (${counts.workspaces}) < sumber (${validWsIds.size}). Tabel _v1_* dipertahankan.`);
  }
  if (counts.payments < migratedPayments) {
    throw new Error(`Verifikasi gagal: jumlah payments (${counts.payments}) < sumber (${migratedPayments}). Tabel _v1_* dipertahankan.`);
  }
  if (counts.uploads < migratedUploads) {
    throw new Error(`Verifikasi gagal: jumlah uploads (${counts.uploads}) < sumber (${migratedUploads}). Tabel _v1_* dipertahankan.`);
  }
  if (counts.projects < (sourceDomainCounts.projects ?? 0)) {
    throw new Error(`Verifikasi gagal: jumlah projects (${counts.projects}) < sumber (${sourceDomainCounts.projects ?? 0}). Tabel _v1_* dipertahankan.`);
  }
  if (counts.tasks < (sourceDomainCounts.tasks ?? 0)) {
    throw new Error(`Verifikasi gagal: jumlah tasks (${counts.tasks}) < sumber (${sourceDomainCounts.tasks ?? 0}). Tabel _v1_* dipertahankan.`);
  }

  // 17. Hapus tabel _v1_* agar `prisma db push --skip-generate` berjalan bersih tanpa pesan kehilangan data.
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const t of [...V1_CORE_TABLES, ...LARAVEL_LEGACY_TABLES]) {
      await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS \`${BACKUP_PREFIX}${t}\``);
    }
  } finally {
    await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  }

  log(`Migrasi V1 -> V2 selesai: ${JSON.stringify(counts)}`);
  return { status: 'migrated', backupPath, summary: counts };
}
