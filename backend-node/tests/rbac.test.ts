import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app, auth, pull, push, resetDb, setRole, signUp, team, useDefaultPlan } from './helpers';

beforeEach(async () => {
  await resetDb();
  useDefaultPlan('bisnis');
});

const get = (path: string, token: string) => request(app).get(path).set(auth(token)).timeout(8000);
const post = (path: string, token: string, body: object = {}) => request(app).post(path).set(auth(token)).timeout(8000).send(body);
const patch = (path: string, token: string, body: object = {}) => request(app).patch(path).set(auth(token)).timeout(8000).send(body);
const del = (path: string, token: string, body?: object) => {
  const r = request(app).delete(path).set(auth(token)).timeout(8000);
  return body === undefined ? r : r.send(body);
};
const rec = (c: string, data: { id: string } & Record<string, unknown>) => [{ c, id: data.id, data }];

async function rolesOf(token: string) {
  const res = await get('/api/roles', token).expect(200);
  return res.body.roles as Array<{ id: number; key: string; name: string; is_owner: boolean; is_system: boolean; permissions: string[]; member_count: number }>;
}

describe('RBAC: izin workspace & peran bawaan', () => {
  it('pendaftar menjadi Pemilik dengan izin penuh (tanpa batasan scope proyek) dan izin dikirim ke klien', async () => {
    const owner = await signUp('Pemilik');
    const me = await get('/api/auth/me', owner.token).expect(200);
    expect(me.body.user.role).toBe('owner');
    expect(me.body.user.is_superadmin).toBe(false);
    expect(me.body.user.permissions).toEqual(expect.arrayContaining([
      'beranda.view', 'proyek.manage', 'tugas.delete_any', 'tugas.move', 'komentar.moderate', 'proyek.delete',
      'waktu.view_all', 'waktu.manage_rates', 'crm.manage', 'keuangan.view', 'keuangan.manage', 'keuangan.mark_paid',
      'sdm.manage', 'cuti.approve', 'anggota.view', 'anggota.manage', 'anggota.role', 'peran.manage', 'otomasi.manage',
      'template.manage', 'integrasi.manage', 'integrasi.send', 'pengaturan.manage', 'modul.manage', 'langganan.manage', 'audit.view',
    ]));
    expect(me.body.user.permissions).not.toContain('proyek.scope_assigned');

    const wsList = await get('/api/workspaces', owner.token).expect(200);
    expect(wsList.body.workspaces[0]).toMatchObject({ role: 'owner', role_name: 'Pemilik' });
  });

  it('lima peran bawaan tersedia; Anggota tanpa CRM/Keuangan/Anggota dan tidak bisa mengubah peran', async () => {
    const { owner, member } = await team();
    const roles = await rolesOf(owner.token);
    expect(roles.map((r) => r.key)).toEqual(expect.arrayContaining(['owner', 'admin', 'member', 'finance', 'viewer']));
    const ownerRole = roles.find((r) => r.key === 'owner')!;
    const memberRole = roles.find((r) => r.key === 'member')!;
    expect(ownerRole.is_owner).toBe(true);
    expect(ownerRole.permissions).toHaveLength(39);

    const me = await get('/api/auth/me', member.token).expect(200);
    expect(me.body.user.role).toBe('member');
    expect(me.body.user.permissions).toEqual(expect.arrayContaining(['beranda.view', 'proyek.view', 'proyek.manage', 'tugas.move', 'waktu.manage', 'sdm.view']));
    for (const forbidden of ['crm.view', 'crm.manage', 'keuangan.view', 'keuangan.manage', 'anggota.view', 'peran.manage', 'otomasi.manage', 'integrasi.send', 'modul.manage', 'langganan.manage']) {
      expect(me.body.user.permissions).not.toContain(forbidden);
    }
    expect(memberRole.permissions).not.toContain('crm.manage');

    // Anggota tidak bisa melihat daftar peran, mengundang, atau mengubah peran siapa pun.
    await get('/api/roles', member.token).expect(403);
    await post('/api/invites', member.token, { email: 'x@test.id', role: 'member' }).expect(403);
    await patch(`/api/members/${member.id}`, owner.token, { role: 'member' }).expect(200);
    await patch(`/api/members/${owner.id}`, owner.token, { role: 'admin' }).expect(422); // tidak dapat mengubah peran sendiri
    await patch(`/api/members/${member.id}`, member.token, { role: 'admin' }).expect(403);
  });

  it('Anggota tidak menerima data CRM/Keuangan dan ditolak menulis CRM; Admin punya CRM', async () => {
    const { owner, member: admin } = await team('admin');
    const outsider = await signUp('Biasa');
    // owner mengundang anggota biasa terpisah untuk workspace yang sama
    const email = `biasa${Date.now()}@test.id`;
    const inv = await post('/api/invites', owner.token, { email, role: 'member' }).expect(201);
    const member = await signUp('Biasa', { email, invite: inv.body.token });

    const crm = rec('clients', { id: 'cl1', company: 'PT Rahasia' });
    await push(owner.token, crm).expect(200);
    const asAdmin = await pull(admin.token).expect(200);
    expect(asAdmin.body.collections.clients).toMatchObject([{ id: 'cl1', company: 'PT Rahasia' }]);
    const asMember = await pull(member.token).expect(200);
    expect(asMember.body.collections.clients).toEqual([]);
    expect(JSON.stringify(asMember.body)).not.toContain('PT Rahasia');
    expect(JSON.stringify((await pull(outsider.token)).body)).not.toContain('PT Rahasia');
    await push(member.token, crm).expect(403);
    await push(admin.token, rec('clients', { id: 'cl2', company: 'PT Admin' })).expect(200);
  });

  it('batasan proyek (scope_assigned) menyaring proyek/tugas dan menolak akses ke proyek lain', async () => {
    const { owner, member } = await team();
    const project = (id: string, memberIds: string[]) => ({ c: 'projects', id, data: { id, name: id, status: 'active', memberIds } });
    const task = (id: string, projectId: string, title: string) => ({ c: 'tasks', id, data: { id, title, projectId, createdBy: owner.me } });
    await push(owner.token, [project('p1', [owner.me]), project('p2', [owner.me, member.me]), task('t1', 'p1', 'Rahasia'), task('t2', 'p2', 'Terbuka')]).expect(200);

    const role = (await post('/api/roles', owner.token, { name: 'Tamu Proyek', permissions: ['proyek.view', 'proyek.manage', 'proyek.scope_assigned'] }).expect(201)).body.role;
    await patch(`/api/members/${member.id}`, owner.token, { roleId: role.id }).expect(200);

    const seen = await pull(member.token).expect(200);
    expect(seen.body.permissions).toContain('proyek.scope_assigned');
    expect(seen.body.collections.projects.map((p: any) => p.id)).toEqual(['p2']);
    expect(seen.body.collections.tasks.map((t: any) => t.id)).toEqual(['t2']);
    expect(JSON.stringify(seen.body)).not.toContain('Rahasia');

    await push(member.token, [{ c: 'tasks', id: 't3', data: { id: 't3', title: 'Curang', projectId: 'p1' } }]).expect(403);
    await push(member.token, [{ c: 'tasks', id: 't1', data: { id: 't1', title: 'Ubah', projectId: 'p1', createdBy: owner.me } }]).expect(403);
    await push(member.token, [{ c: 'projects', id: 'p1', data: { id: 'p1', name: 'Bobol', status: 'active' } }]).expect(403);
    await push(member.token, [{ c: 'tasks', id: 't4', data: { id: 't4', title: 'Sah', projectId: 'p2' } }]).expect(200);
  });
});

describe('RBAC: peran kustom & pengaturan izin oleh Pemilik', () => {
  it('Pemilik membuat peran halaman-terbatas, menetapkannya, dan izin langsung berlaku', async () => {
    const { owner, member } = await team();
    const created = await post('/api/roles', owner.token, { name: 'Staf CRM', description: 'Hanya CRM', permissions: ['crm.view', 'crm.manage'] }).expect(201);
    const role = created.body.role;
    expect(role).toMatchObject({ key: 'staf-crm', name: 'Staf CRM', is_owner: false, is_system: false });
    expect(role.permissions).toEqual(expect.arrayContaining(['beranda.view', 'crm.view', 'crm.manage']));
    expect(role.permissions).not.toContain('proyek.view');

    await patch(`/api/members/${member.id}`, owner.token, { roleId: role.id }).expect(200);
    const me = await get('/api/auth/me', member.token).expect(200);
    expect(me.body.user.role).toBe('staf-crm');
    expect(me.body.user.permissions).toContain('crm.manage');

    await push(member.token, rec('clients', { id: 'cl1', company: 'PT CRM' })).expect(200);
    await push(member.token, [{ c: 'tasks', id: 't1', data: { id: 't1', title: 'Tidak boleh' } }]).expect(403);
    const seen = await pull(member.token).expect(200);
    expect(seen.body.collections.invoices).toEqual([]);
    expect(seen.body.collections.clients).toMatchObject([{ id: 'cl1', company: 'PT CRM' }]);

    // Peran dipakai anggota → tidak bisa dihapus tanpa pemindahan.
    await del(`/api/roles/${role.id}`, owner.token).expect(422);
    const roles = await rolesOf(owner.token);
    const memberRole = roles.find((r) => r.key === 'member')!;
    await del(`/api/roles/${role.id}`, owner.token, { reassignTo: memberRole.id }).expect(200);
    expect((await get('/api/auth/me', member.token).expect(200)).body.user.role).toBe('member');
  });

  it('validasi kode izin, peran Pemilik terkunci, peran bawaan tak bisa dihapus, duplikat & reset', async () => {
    const { owner } = await team();
    const roles = await rolesOf(owner.token);
    const ownerRole = roles.find((r) => r.key === 'owner')!;
    const adminRole = roles.find((r) => r.key === 'admin')!;

    await post('/api/roles', owner.token, { name: 'Rusak', permissions: ['tidak.ada'] }).expect(422);
    await post('/api/roles', owner.token, { name: '   ' }).expect(422);
    await patch(`/api/roles/${ownerRole.id}`, owner.token, { permissions: ['beranda.view'] }).expect(422);
    await patch(`/api/roles/${ownerRole.id}`, owner.token, { name: 'Bukan Pemilik' }).expect(422);
    await del(`/api/roles/${ownerRole.id}`, owner.token).expect(422);
    await del(`/api/roles/${adminRole.id}`, owner.token).expect(422); // peran bawaan tidak dapat dihapus
    await post(`/api/roles/${ownerRole.id}/reset`, owner.token, {}).expect(422);

    // Nama peran bawaan tidak bisa diubah seenaknya, tetapi izinnya bisa diatur dan dikembalikan.
    await patch(`/api/roles/${adminRole.id}`, owner.token, { name: 'Super Admin' }).expect(422);
    const dup = await post(`/api/roles/${adminRole.id}/duplicate`, owner.token, {}).expect(201);
    expect(dup.body.role).toMatchObject({ is_system: false, is_owner: false });
    expect(dup.body.role.name).toContain('salinan');
    expect(dup.body.role.permissions).toEqual(expect.arrayContaining(adminRole.permissions));
    await del(`/api/roles/${dup.body.role.id}`, owner.token).expect(200);

    // Peran bawaan: ubah lalu kembalikan ke bawaan.
    await patch(`/api/roles/${adminRole.id}`, owner.token, { permissions: ['beranda.view', 'proyek.view'] }).expect(200);
    const changed = (await rolesOf(owner.token)).find((r) => r.key === 'admin')!;
    expect(changed.permissions).toEqual(['beranda.view', 'proyek.view']);
    await post(`/api/roles/${adminRole.id}/reset`, owner.token, {}).expect(200);
    const reset = (await rolesOf(owner.token)).find((r) => r.key === 'admin')!;
    expect(reset.permissions).toEqual(expect.arrayContaining(['keuangan.view', 'crm.manage', 'anggota.manage']));
    expect(reset.permissions).not.toContain('peran.manage');

    // Role kustom baru bisa diubah namanya.
    const custom = await post('/api/roles', owner.token, { name: 'Operator', permissions: ['crm.view'] }).expect(201);
    const renamed = await patch(`/api/roles/${custom.body.role.id}`, owner.token, { name: 'Operator CRM', description: 'Baru' }).expect(200);
    expect(renamed.body.role).toMatchObject({ name: 'Operator CRM', description: 'Baru' });
  });

  it('perubahan izin peran langsung berlaku (rev naik) tanpa login ulang; reset mengembalikan akses', async () => {
    const { owner, member: admin } = await team('admin');
    const before = await pull(admin.token).expect(200);
    expect(before.body.permissions).toContain('keuangan.view');
    expect(before.body.collections.invoices).toHaveLength(0);

    const roles = await rolesOf(owner.token);
    const adminRole = roles.find((r) => r.key === 'admin')!;
    await patch(`/api/roles/${adminRole.id}`, owner.token, { permissions: ['beranda.view', 'proyek.view'] }).expect(200);

    const after = await pull(admin.token).expect(200);
    expect(after.body.rev).toBeGreaterThan(before.body.rev);
    expect(after.body.permissions).not.toContain('keuangan.view');
    expect(after.body.permissions).toEqual(expect.arrayContaining(['beranda.view', 'proyek.view']));
    await push(owner.token, rec('invoices', { id: 'i1', number: 'INV-1' })).expect(200);
    expect((await pull(admin.token).expect(200)).body.collections.invoices).toEqual([]);

    await post(`/api/roles/${adminRole.id}/reset`, owner.token, {}).expect(200);
    const restored = await pull(admin.token).expect(200);
    expect(restored.body.permissions).toContain('keuangan.view');
    expect(restored.body.collections.invoices).toMatchObject([{ id: 'i1' }]);
  });

  it('tidak bisa mencabut izin kelola peran dari peran sendiri', async () => {
    const { owner, member } = await team();
    const cr = await post('/api/roles', owner.token, { name: 'Pengelola Peran', permissions: ['anggota.view', 'peran.manage', 'crm.view'] }).expect(201);
    await patch(`/api/members/${member.id}`, owner.token, { roleId: cr.body.role.id }).expect(200);
    // Pemilik peran ini boleh mengubah peran lain (mis. peran kustom baru), tetapi mencabut peran.manage dari perannya sendiri ditolak.
    await patch(`/api/roles/${cr.body.role.id}`, member.token, { permissions: ['anggota.view', 'crm.view'] }).expect(422);
    // Boleh mengubah izin peran lain.
    const other = await post('/api/roles', member.token, { name: 'Tanpa Peran' }).expect(201);
    await patch(`/api/roles/${other.body.role.id}`, member.token, { permissions: ['crm.view', 'crm.manage'] }).expect(200);
    // Hanya pemilik peran yang bisa mengelola peran; anggota biasa tidak.
    const { member: plain } = await team();
    await post('/api/roles', plain.token, { name: 'Nekat' }).expect(403);
  });

  it('audit workspace mencatat perubahan peran & keanggotaan; hanya bisa dibaca dengan audit.view', async () => {
    const { owner, member } = await team();
    const cr = await post('/api/roles', owner.token, { name: 'Auditor', permissions: ['audit.view'] }).expect(201);
    await patch(`/api/members/${member.id}`, owner.token, { roleId: cr.body.role.id }).expect(200);

    const audit = await get('/api/audit', owner.token).expect(200);
    const actions = audit.body.events.map((e: any) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['role.created', 'member.role_changed']));
    const ev = audit.body.events.find((e: any) => e.action === 'member.role_changed');
    expect(ev.meta).toMatchObject({ from: 'member', to: 'auditor' });
    await get('/api/audit', member.token).expect(200); // peran Auditor punya audit.view
    const plain = await team();
    await get('/api/audit', plain.member.token).expect(403);
    // audit_events bukan koleksi /sync
    const res = await pull(owner.token).expect(200);
    expect(JSON.stringify(res.body)).not.toContain('role.created');
  });
});

describe('RBAC: administrator platform (platform_admins) terpisah dari peran workspace', () => {
  it('peran workspace tidak membuka endpoint /system; grant & revoke platform admin langsung berlaku', async () => {
    const { owner, member } = await team();
    await get('/api/system/stats', owner.token).expect(403);
    await get('/api/system/admins', owner.token).expect(403);
    await post('/api/system/admins', owner.token, { email: 'tidak@test.id' }).expect(403);

    // Jadikan owner superadmin (bukan lewat kolom users; lewat platform_admins).
    await setRole(owner.id, 'superadmin');
    const me = await get('/api/auth/me', owner.token).expect(200);
    expect(me.body.user).toMatchObject({ role: 'owner', is_superadmin: true });
    const own = await get('/api/system/admins', owner.token).expect(200);
    expect(own.body.admins.find((a: any) => a.user_id === owner.id)).toMatchObject({ active: true });

    // Grant ke pengguna lain lewat email → langsung bisa membuka /system, lalu dicabut → langsung 403.
    const targetEmail = `calonadmin${Date.now()}@test.id`;
    const target = await signUp('Calon Admin', { email: targetEmail });
    await post('/api/system/admins', owner.token, { email: targetEmail, note: 'uji' }).expect(201);
    await get('/api/system/stats', target.token).expect(200);
    await del(`/api/system/admins/${target.id}`, owner.token).expect(200);
    await get('/api/system/stats', target.token).expect(403);
    await post('/api/system/admins', owner.token, { email: targetEmail, note: 'kembali' }).expect(201);
    await get('/api/system/stats', target.token).expect(200);
    await del(`/api/system/admins/${target.id}`, owner.token).expect(200);

    // Administrator terakhir tidak dapat dicabut.
    await del(`/api/system/admins/${owner.id}`, owner.token).expect(422);
    // Endpoint peran pengguna hanya menerima peran workspace, bukan superadmin.
    await patch(`/api/system/users/${member.id}/role`, owner.token, { role: 'superadmin' }).expect(422);
    await patch(`/api/system/users/${member.id}/role`, owner.token, { role: 'admin' }).expect(200);
    expect((await pull(member.token).expect(200)).body.permissions).toContain('keuangan.manage');
  });

  it('superadmin tidak otomatis menjadi anggota workspace lain; akses workspace tetap mengikuti peran membership', async () => {
    const { owner: superOwner, member: admin } = await team('admin');
    await setRole(superOwner.id, 'superadmin');
    // Superadmin dari workspace lain tidak bisa memakai /sync workspace ini (bukan anggota).
    const { owner: otherOwner } = await team();
    await setRole(otherOwner.id, 'superadmin');
    const wsId = superOwner.workspaceId;
    await request(app).get('/api/sync').set(auth(otherOwner.token)).set('X-Workspace-Id', String(wsId)).expect(403);
    // Anggota workspace tetap melihat peran workspace apa adanya.
    const adminMe = await get('/api/auth/me', admin.token).expect(200);
    expect(adminMe.body.user).toMatchObject({ role: 'admin', is_superadmin: false });
  });
});
