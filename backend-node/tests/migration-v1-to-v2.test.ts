import crypto from 'node:crypto';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db';
import { migrateV1ToV2 } from '../src/services/migrateV1ToV2';
import { app, PASSWORD, resetDb } from './helpers';

const V1_DDL = [
  `CREATE TABLE \`users\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`workspace_id\` BIGINT UNSIGNED NULL,
    \`role\` VARCHAR(16) NOT NULL DEFAULT 'member',
    \`name\` VARCHAR(255) NOT NULL,
    \`email\` VARCHAR(255) NOT NULL,
    \`email_verified_at\` TIMESTAMP(0) NULL,
    \`password\` VARCHAR(255) NOT NULL,
    \`remember_token\` VARCHAR(100) NULL,
    \`created_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    \`updated_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    UNIQUE INDEX \`users_email_unique\`(\`email\`),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`workspaces\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`name\` VARCHAR(255) NOT NULL,
    \`owner_id\` BIGINT UNSIGNED NULL,
    \`created_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    \`updated_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    \`rev\` BIGINT UNSIGNED NOT NULL DEFAULT 0,
    \`plan\` VARCHAR(16) NOT NULL DEFAULT 'gratis',
    \`plan_until\` TIMESTAMP(0) NULL,
    \`trial_used\` BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`memberships\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`workspace_id\` BIGINT UNSIGNED NOT NULL,
    \`user_id\` BIGINT UNSIGNED NOT NULL,
    \`role\` VARCHAR(16) NOT NULL DEFAULT 'member',
    \`created_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    UNIQUE INDEX \`memberships_workspace_user_unique\`(\`workspace_id\`, \`user_id\`),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`invites\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`workspace_id\` BIGINT UNSIGNED NOT NULL,
    \`email\` VARCHAR(190) NOT NULL,
    \`role\` VARCHAR(16) NOT NULL DEFAULT 'member',
    \`token\` VARCHAR(40) NOT NULL,
    \`invited_by\` BIGINT UNSIGNED NULL,
    \`accepted_at\` TIMESTAMP(0) NULL,
    \`created_at\` TIMESTAMP(0) NULL,
    \`updated_at\` TIMESTAMP(0) NULL,
    UNIQUE INDEX \`invites_token_unique\`(\`token\`),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`api_tokens\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`user_id\` BIGINT UNSIGNED NOT NULL,
    \`token_hash\` VARCHAR(64) NOT NULL,
    \`last_used_at\` TIMESTAMP(0) NULL,
    \`created_at\` TIMESTAMP(0) NULL,
    \`updated_at\` TIMESTAMP(0) NULL,
    \`name\` VARCHAR(60) NULL,
    UNIQUE INDEX \`api_tokens_token_hash_unique\`(\`token_hash\`),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`password_reset_tokens\` (
    \`email\` VARCHAR(255) NOT NULL,
    \`token\` VARCHAR(255) NOT NULL,
    \`created_at\` TIMESTAMP(0) NULL,
    PRIMARY KEY (\`email\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`records\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`workspace_id\` BIGINT UNSIGNED NOT NULL,
    \`collection\` VARCHAR(32) NOT NULL,
    \`rid\` VARCHAR(100) NOT NULL,
    \`data\` LONGTEXT NOT NULL,
    \`created_at\` TIMESTAMP(0) NULL,
    \`updated_at\` TIMESTAMP(0) NULL,
    UNIQUE INDEX \`records_workspace_id_collection_rid_unique\`(\`workspace_id\`, \`collection\`, \`rid\`),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`uploads\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`workspace_id\` BIGINT UNSIGNED NOT NULL,
    \`original_name\` VARCHAR(255) NOT NULL,
    \`stored_name\` VARCHAR(255) NOT NULL,
    \`mime_type\` VARCHAR(100) NOT NULL,
    \`size\` BIGINT UNSIGNED NOT NULL,
    \`uploaded_by\` BIGINT UNSIGNED NOT NULL,
    \`created_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`payments\` (
    \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`workspace_id\` BIGINT UNSIGNED NOT NULL,
    \`invoice_rid\` VARCHAR(100) NOT NULL,
    \`order_id\` VARCHAR(50) NOT NULL,
    \`amount\` BIGINT UNSIGNED NOT NULL,
    \`status\` VARCHAR(16) NOT NULL DEFAULT 'pending',
    \`kind\` VARCHAR(16) NOT NULL DEFAULT 'invoice',
    \`meta\` TEXT NULL,
    \`provider_tx\` VARCHAR(100) NULL,
    \`qr_string\` TEXT NULL,
    \`base_amount\` BIGINT UNSIGNED NULL,
    \`unique_code\` INT NULL,
    \`proof_file\` VARCHAR(100) NULL,
    \`proof_name\` VARCHAR(255) NULL,
    \`submitted_at\` TIMESTAMP(0) NULL,
    \`reviewed_by\` BIGINT UNSIGNED NULL,
    \`reviewed_at\` TIMESTAMP(0) NULL,
    \`review_note\` VARCHAR(500) NULL,
    \`expires_at\` TIMESTAMP(0) NULL,
    \`paid_at\` TIMESTAMP(0) NULL,
    \`created_by\` BIGINT UNSIGNED NULL,
    \`created_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    \`updated_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    UNIQUE INDEX \`payments_order_id_unique\`(\`order_id\`),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`platform_settings\` (
    \`key\` VARCHAR(64) NOT NULL,
    \`value\` LONGTEXT NOT NULL,
    \`updated_by\` BIGINT UNSIGNED NULL,
    \`updated_at\` TIMESTAMP(0) NULL DEFAULT CURRENT_TIMESTAMP(0),
    PRIMARY KEY (\`key\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE \`migrations\` (\`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT, \`migration\` VARCHAR(255) NOT NULL, \`batch\` INT NOT NULL, PRIMARY KEY (\`id\`))`,
  `CREATE TABLE \`sessions\` (\`id\` VARCHAR(255) NOT NULL, \`payload\` LONGTEXT NOT NULL, \`last_activity\` INT NOT NULL, PRIMARY KEY (\`id\`))`,
];

async function dropAllTablesInTestDb() {
  const rows = await prisma.$queryRawUnsafe<Array<{ db: string }>>('SELECT DATABASE() AS db');
  const db = rows[0]?.db ?? '';
  if (!db.endsWith('_test')) throw new Error(`Refusing to drop non-test database: ${db}`);
  const tables = await prisma.$queryRawUnsafe<Array<{ TABLE_NAME: string }>>(
    'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ?',
    db
  );
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const { TABLE_NAME } of tables) {
      await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS \`${TABLE_NAME}\``);
    }
  } finally {
    await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  }
}

describe('Migrasi database V1 (main) ke V2 (development)', () => {
  afterAll(async () => {
    await resetDb();
  });

  it('memigrasikan seluruh data V1 tanpa kehilangan satu pun dan lulus prisma db push --skip-generate', async () => {
    await dropAllTablesInTestDb();

    for (const ddl of V1_DDL) {
      await prisma.$executeRawUnsafe(ddl);
    }

    const hash = await bcrypt.hash(PASSWORD, 10);
    const future = new Date(Date.now() + 30 * 864e5);
    const legacyRawToken = 'legacy-session-token-1234567890';
    const legacyTokenHash = crypto.createHash('sha256').update(legacyRawToken).digest('hex');

    // Users: #1 superadmin, #2 owner, #3 member
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`users\` (id, workspace_id, role, name, email, email_verified_at, password) VALUES
        (1, 1, 'superadmin', 'Super Admin', 'super@rampung.test', NOW(), ?),
        (2, 1, 'owner', 'Pemilik Lama', 'owner@rampung.test', NOW(), ?),
        (3, 1, 'member', 'Anggota Lama', 'member@rampung.test', NOW(), ?)`,
      hash,
      hash,
      hash
    );

    // Workspaces: #1 Bisnis aktif + trial used, #2 Gratis nama sama (uji slug unik)
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`workspaces\` (id, name, owner_id, rev, plan, plan_until, trial_used) VALUES
        (1, 'Studio Lama', 2, 42, 'bisnis', ?, 1),
        (2, 'Studio Lama', 2, 7, 'gratis', NULL, 0)`,
      future
    );

    // Memberships: multi-workspace untuk Pemilik Lama (#2 owner di WS 1, admin di WS 2)
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`memberships\` (workspace_id, user_id, role) VALUES
        (1, 2, 'owner'),
        (1, 3, 'member'),
        (2, 2, 'admin')`
    );

    // Invites, api_tokens, password_reset_tokens, uploads
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`invites\` (id, workspace_id, email, role, token, invited_by, created_at) VALUES
        (1, 1, 'baru@rampung.test', 'admin', 'tok-inv-v1-12345', 2, NOW())`
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`api_tokens\` (id, user_id, token_hash, created_at, updated_at) VALUES
        (1, 2, ?, NOW(), NOW())`,
      legacyTokenHash
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`password_reset_tokens\` (email, token, created_at) VALUES
        ('member@rampung.test', 'reset-hash-v1', NOW())`
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`uploads\` (id, workspace_id, original_name, stored_name, mime_type, size, uploaded_by) VALUES
        (1, 1, 'brief-klien.pdf', 'brief_abc123.pdf', 'application/pdf', 204800, 2)`
    );

    // Platform settings (termasuk base64 qrisImage > 64 KB seperti di produksi V1)
    const bigPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60 * 1024, 0x41)]);
    const paymentSettingsJson = JSON.stringify({
      accounts: [{ id: 'acc-1', bank: 'BCA', number: '1234567890', holder: 'PT Rampung' }],
      qrisImage: `data:image/png;base64,${bigPng.toString('base64')}`,
      qrisName: 'Rampung Official',
      instructions: 'Transfer sesuai nominal unik.',
      uniqueCode: true,
    });
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`platform_settings\` (\`key\`, \`value\`, \`updated_by\`) VALUES ('payment', ?, 1)`,
      paymentSettingsJson
    );

    // Payments
    await prisma.$executeRawUnsafe(
      `INSERT INTO \`payments\` (id, workspace_id, invoice_rid, order_id, amount, base_amount, unique_code, status, kind, meta, proof_file, proof_name, paid_at, created_by) VALUES
        (1, 1, 'plan-pro-1', 'ORD-V1-001', 149123, 149000, 123, 'paid', 'plan', ?, 'proof-v1.png', 'bukti.png', NOW(), 2)`,
      JSON.stringify({ plan: 'pro', period: 'monthly', seats: 2, months: 1 })
    );

    // Records V1 (termasuk task-1 yang bergantung pada task-2 yang urutannya sesudah task-1)
    const portalToken = 'PortalTokV1Abc123456';
    const v1Records: Array<[number, string, string, Record<string, any>]> = [
      [1, 'workspace', 'ws', {
        name: 'Studio Lama',
        hourlyRate: 150000,
        company: { name: 'PT Studio Lama', npwp: '01.234.567', bankName: 'Mandiri', bankNumber: '99887766', bankHolder: 'PT Studio Lama' },
        enabledModules: { timeTracking: true, crm: false, finance: false, sdm: false },
      }],
      [1, 'members', 'u2', { id: 'u2', name: 'Pemilik Lama', color: '#0f766e', title: 'Founder' }],
      [1, 'spaces', 'sp-1', { id: 'sp-1', name: 'Divisi Web', description: 'Proyek web' }],
      [1, 'clients', 'cl-1', { id: 'cl-1', company: 'PT Sinar Abadi', contact: 'Budi', email: 'budi@sinar.test', phone: '0812345', status: 'active' }],
      [1, 'projects', 'pr-1', {
        id: 'pr-1', name: 'Website Korporat', description: 'Migrasi portal', spaceId: 'sp-1', status: 'active',
        color: '#2563eb', memberIds: ['u2', 'u3'], clientPortalEnabled: true, portalToken,
      }],
      [1, 'tasks', 'tk-1', {
        id: 'tk-1', projectId: 'pr-1', title: 'Deploy Produksi', description: 'Tahap akhir', status: 'in_progress',
        priority: 'high', assigneeId: 'u3', watcherIds: ['u2'], dependencies: ['tk-2'],
        subtasks: [{ id: 'sub-1', title: 'Cek backup', completed: true }],
        attachments: [{ name: 'brief-klien.pdf', url: '/api/uploads/brief_abc123.pdf', size: 204800 }],
      }],
      [1, 'tasks', 'tk-2', {
        id: 'tk-2', projectId: 'pr-1', title: 'Migrasi Skema DB', status: 'done', priority: 'urgent', assigneeId: 'u2',
      }],
      [1, 'comments', 'cm-1', { id: 'cm-1', taskId: 'tk-1', userId: 'u2', content: 'Pastikan data aman' }],
      [1, 'deals', 'dl-1', { id: 'dl-1', clientId: 'cl-1', title: 'Retainer Q1', value: 25000000, stage: 'won' }],
      [1, 'invoices', 'inv-1', {
        id: 'inv-1', number: 'INV/2026/001', clientId: 'cl-1', projectId: 'pr-1', status: 'sent',
        items: [{ description: 'Jasa Website', qty: 1, price: 15000000 }],
      }],
      [1, 'expenses', 'exp-1', { id: 'exp-1', projectId: 'pr-1', title: 'Sewa VPS', category: 'Infra', amount: 500000, date: '2026-11-01' }],
      [1, 'timeEntries', 'te-1', { id: 'te-1', projectId: 'pr-1', taskId: 'tk-1', userId: 'u2', date: '2026-11-02', durationSeconds: 3600, isBillable: true, note: 'Setup DB' }],
      [1, 'attendances', 'att-1', { id: 'att-1', userId: 'u2', date: '2026-11-02', clockIn: '09:00', clockOut: '17:00', status: 'present' }],
      [1, 'leaves', 'lv-1', { id: 'lv-1', userId: 'u3', type: 'annual', startDate: '2026-12-01', endDate: '2026-12-02', days: 2, status: 'approved', reason: 'Cuti keluarga' }],
      [1, 'automations', 'aut-1', { id: 'aut-1', projectId: 'pr-1', name: 'Notif Selesai', trigger: 'task_done', action: 'notify', enabled: true }],
      [1, 'automationRuns', 'run-key-v1-1', { done: true }],
    ];

    for (const [wsId, col, rid, data] of v1Records) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO \`records\` (workspace_id, collection, rid, data, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(), NOW())`,
        wsId,
        col,
        rid,
        JSON.stringify(data)
      );
    }

    // Jalankan migrasi V1 -> V2
    const firstRun = await migrateV1ToV2({ backup: false, logger: () => undefined });
    expect(firstRun.status).toBe('migrated');

    // Simulasikan start:prod: `prisma db push --skip-generate` TANPA --accept-data-loss harus sukses 0.
    const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma');
    execFileSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'db', 'push', '--skip-generate', '--schema', schemaPath],
      { env: process.env, encoding: 'utf8' }
    );

    // Jalankan kedua kalinya: harus idempoten ('already_v2')
    const secondRun = await migrateV1ToV2({ backup: false, logger: () => undefined });
    expect(secondRun.status).toBe('already_v2');

    // 1. Sesi token lama masih valid dan mengembalikan daftar workspace
    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${legacyRawToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('owner@rampung.test');

    const wsListRes = await request(app).get('/api/workspaces').set('Authorization', `Bearer ${legacyRawToken}`);
    expect(wsListRes.status).toBe(200);
    expect(wsListRes.body.workspaces).toHaveLength(2);

    // 2. Sync penuh mengembalikan seluruh koleksi beserta dependensi & subtask
    const syncRes = await request(app)
      .get('/api/sync')
      .set('Authorization', `Bearer ${legacyRawToken}`)
      .set('X-Workspace-Id', '1');
    expect(syncRes.status).toBe(200);
    const cols = syncRes.body.collections;
    expect(cols.workspace[0].company.name).toBe('PT Studio Lama');
    expect(cols.workspace[0].enabledModules.timeTracking).toBe(true);
    expect(cols.projects).toHaveLength(1);
    expect(cols.tasks).toHaveLength(2);
    const tk1 = cols.tasks.find((t: any) => t.id === 'tk-1');
    expect(tk1.dependencies).toEqual(['tk-2']);
    expect(tk1.subtasks).toHaveLength(1);
    expect(tk1.attachments).toHaveLength(1);
    expect(cols.clients).toHaveLength(1);
    expect(cols.deals).toHaveLength(1);
    expect(cols.invoices).toHaveLength(1);
    expect(cols.expenses).toHaveLength(1);
    expect(cols.timeEntries).toHaveLength(1);
    expect(cols.attendances).toHaveLength(1);
    expect(cols.leaves).toHaveLength(1);
    expect(cols.automations).toHaveLength(1);

    // 3. Billing & paket Bisnis tetap aktif
    const billingRes = await request(app)
      .get('/api/billing')
      .set('Authorization', `Bearer ${legacyRawToken}`)
      .set('X-Workspace-Id', '1');
    expect(billingRes.status).toBe(200);
    expect(billingRes.body.plan).toBe('bisnis');
    expect(billingRes.body.history).toHaveLength(1);
    expect(billingRes.body.history[0].orderId).toBe('ORD-V1-001');

    // 4. Superadmin dapat login & melihat pengaturan pembayaran dan workspace
    const superLogin = await request(app).post('/api/auth/login').send({ email: 'super@rampung.test', password: PASSWORD });
    expect(superLogin.status).toBe(200);
    const superToken = superLogin.body.token;

    const sysWsRes = await request(app).get('/api/system/workspaces').set('Authorization', `Bearer ${superToken}`);
    expect(sysWsRes.status).toBe(200);
    expect(sysWsRes.body.workspaces).toHaveLength(2);

    const sysPayRes = await request(app).get('/api/system/payment-settings').set('Authorization', `Bearer ${superToken}`);
    expect(sysPayRes.status).toBe(200);
    expect(sysPayRes.body.accounts).toHaveLength(1);
    expect(sysPayRes.body.accounts[0].bank).toBe('BCA');
    expect(sysPayRes.body.qrisImage).toMatch(/^data:image\/png;base64,/);

    // 5. Portal klien tetap terbuka dengan token lama
    const portalRes = await request(app).get(`/api/portal/${portalToken}`);
    expect(portalRes.status).toBe(200);
    expect(portalRes.body.project.name).toBe('Website Korporat');
  }, 120_000);
});
