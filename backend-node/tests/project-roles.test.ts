import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db';
import { backfillProjectRoles } from '../src/services/projectAccess';
import { app, auth, pull, push, resetDb, signUp, team, teamWithAdmin, useDefaultPlan } from './helpers';

beforeEach(async () => {
  await resetDb();
  useDefaultPlan('bisnis');
});

const post = (path: string, token: string, body: object = {}) =>
  request(app).post(path).set(auth(token)).timeout(8000).send(body);
const patch = (path: string, token: string, body: object = {}) =>
  request(app).patch(path).set(auth(token)).timeout(8000).send(body);

type Proj = Record<string, any>;

const projectRec = (id: string, extra: Record<string, unknown> = {}) => ({
  c: 'projects', id, data: { id, name: id, shortName: id, status: 'active', ...extra },
});
const taskRec = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({
  c: 'tasks', id, data: { id, title: `Tugas ${id}`, projectId, ...extra },
});
const commentRec = (id: string, taskId: string, userId: string, extra: Record<string, unknown> = {}) => ({
  c: 'comments', id, data: { id, taskId, userId, content: 'Komentar', ...extra },
});
const activityRec = (id: string, userId: string, projectId: string) => ({
  c: 'activities', id, data: { id, userId, projectId, text: 'Aktivitas' },
});
const timeEntryRec = (id: string, userId: string, projectId: string) => ({
  c: 'timeEntries', id, data: { id, userId, projectId, date: '2026-01-01', durationSeconds: 60 },
});

const projectOf = async (token: string, id: string): Promise<Proj | undefined> => {
  const res = await pull(token).expect(200);
  return (res.body.collections.projects as Proj[]).find((p) => p.id === id);
};
const rolesMap = (p: Proj): Record<string, string> =>
  Object.fromEntries((p.members ?? []).map((m: any) => [String(m.userId), String(m.role)]));

describe('peran tingkat proyek (project_members.role)', () => {
  it('pembuat proyek menjadi Manajer, owner_id tersimpan, payload memuat ownerId/members/myRole', async () => {
    const owner = await signUp('Pemilik');
    await push(owner.token, [projectRec('p1')]).expect(200);

    const db = await prisma.projects.findFirst({ where: { rid: 'p1' } });
    expect(db?.owner_id).toBe(BigInt(owner.id));

    const p = await projectOf(owner.token, 'p1');
    expect(p).toMatchObject({
      ownerId: owner.me,
      members: [{ userId: owner.me, role: 'manager' }],
      memberIds: [owner.me],
      myRole: 'manager',
    });
  });

  it('Penonton proyek hanya bisa membaca: ditolak membuat/mengubah/menghapus tugas, komentar, aktivitas, waktu, dan proyek', async () => {
    const { owner, member, admin } = await teamWithAdmin();
    await push(owner.token, [
      projectRec('p1', {
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: admin.me, role: 'viewer' },
          { userId: member.me, role: 'viewer' },
        ],
      }),
      taskRec('t1', 'p1', { createdBy: owner.me }),
    ]).expect(200);

    expect(await projectOf(member.token, 'p1')).toMatchObject({ id: 'p1', myRole: 'viewer' });
    expect(await projectOf(admin.token, 'p1')).toMatchObject({ id: 'p1', myRole: 'viewer' });

    for (const [token, me] of [[member.token, member.me], [admin.token, admin.me]] as const) {
      const create = await push(token, [taskRec('t2', 'p1', { createdBy: me })]).expect(403);
      expect(create.body.message).toContain('akses baca');
      await push(token, [commentRec('c1', 't1', me)]).expect(403);
      await push(token, [activityRec('a1', me, 'p1')]).expect(403);
      await push(token, [timeEntryRec('te1', me, 'p1')]).expect(403);
    }

    // Admin workspace (biasanya penuh) tetap terbatas oleh peran Penonton di proyek ini.
    const pAdmin = (await projectOf(admin.token, 'p1'))!;
    await push(admin.token, [{ c: 'projects', id: 'p1', data: { ...pAdmin, name: 'Bobol' } }]).expect(403);
    await push(admin.token, [{ c: 'projects', id: 'p1', data: null }]).expect(403);
    await push(admin.token, [taskRec('t1', 'p1', { title: 'Ubah', createdBy: owner.me })]).expect(403);
    await push(admin.token, [{ c: 'tasks', id: 't1', data: null }]).expect(403);

    // Anggota workspace biasa juga tidak dapat mengubah proyek.
    const pMember = (await projectOf(member.token, 'p1'))!;
    await push(member.token, [{ c: 'projects', id: 'p1', data: { ...pMember, name: 'Bobol' } }]).expect(403);

    // Manajer (pembuat proyek) tetap bisa bekerja dan mengubah proyek.
    const pOwner = (await projectOf(owner.token, 'p1'))!;
    await push(owner.token, [
      taskRec('t3', 'p1', { createdBy: owner.me }),
      commentRec('c2', 't1', owner.me),
      { c: 'projects', id: 'p1', data: { ...pOwner, name: 'Proyek Baru' } },
    ]).expect(200);
    expect((await projectOf(owner.token, 'p1'))!.name).toBe('Proyek Baru');
  });

  it('Anggota proyek boleh mengerjakan tugas & komentar, tetapi tidak mengelola atau menghapus proyek', async () => {
    const { owner, admin, member } = await teamWithAdmin();
    await push(owner.token, [
      projectRec('p1', {
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: admin.me, role: 'member' },
          { userId: member.me, role: 'member' },
        ],
      }),
    ]).expect(200);

    expect(await projectOf(admin.token, 'p1')).toMatchObject({ myRole: 'member' });
    expect(await projectOf(member.token, 'p1')).toMatchObject({ myRole: 'member' });

    // admin (peran workspace Pengelola) sebagai Anggota proyek tetap bisa mengerjakan tugas.
    await push(admin.token, [taskRec('t1', 'p1', { createdBy: admin.me })]).expect(200);
    await push(admin.token, [{ c: 'tasks', id: 't1', data: { id: 't1', title: 'Diubah', projectId: 'p1', status: 'done', createdBy: admin.me } }]).expect(200);
    await push(admin.token, [commentRec('c1', 't1', admin.me)]).expect(200);
    await push(admin.token, [activityRec('a1', admin.me, 'p1')]).expect(200);
    await push(admin.token, [timeEntryRec('te1', admin.me, 'p1')]).expect(200);

    const p = (await projectOf(admin.token, 'p1'))!;
    const updateDenied = await push(admin.token, [{ c: 'projects', id: 'p1', data: { ...p, name: 'Bobol' } }]).expect(403);
    expect(updateDenied.body.message).toContain('Hanya Manajer proyek');
    await push(admin.token, [{ c: 'projects', id: 'p1', data: null }]).expect(403);
    await push(admin.token, [{
      c: 'projects', id: 'p1', data: {
        ...p,
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: admin.me, role: 'member' },
          { userId: member.me, role: 'viewer' },
        ],
      },
    }]).expect(403);

    // Anggota workspace biasa juga boleh membuat tugas di proyeknya.
    await push(member.token, [taskRec('t2', 'p1', { createdBy: member.me })]).expect(200);
  });

  it('Manajer proyek tetap dibatasi izin workspace; payload anggota tetap ada tanpa memberIds bila tak berizin', async () => {
    const { owner, member } = await team();
    const role = (await post('/api/roles', owner.token, { name: 'Lihat Proyek', permissions: ['proyek.view'] }).expect(201)).body.role;
    await patch(`/api/members/${member.id}`, owner.token, { roleId: role.id }).expect(200);
    await push(owner.token, [
      projectRec('p1', {
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: member.me, role: 'manager' },
        ],
      }),
      taskRec('t1', 'p1', { createdBy: owner.me }),
    ]).expect(200);

    const seen = await pull(member.token).expect(200);
    const p = seen.body.collections.projects.find((x: any) => x.id === 'p1');
    expect(p.myRole).toBe('manager');
    expect(p.members).toEqual(expect.arrayContaining([{ userId: member.me, role: 'manager' }]));
    expect(p.memberIds).toBeUndefined();

    // Plafon izin workspace: tanpa proyek.manage, Manajer proyek pun tidak bisa menulis.
    await push(member.token, [taskRec('t2', 'p1', { createdBy: member.me })]).expect(403);
    await push(member.token, [commentRec('c1', 't1', member.me)]).expect(403);
    await push(member.token, [{ c: 'projects', id: 'p1', data: { ...p, name: 'Ubah' } }]).expect(403);
  });

  it('mengelola anggota butuh proyek.manage_members + Manajer; peran tidak valid & tanpa Manajer ditolak', async () => {
    const { owner, admin, member } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', {
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: admin.me, role: 'manager' },
        { userId: member.me, role: 'member' },
      ],
    })]).expect(200);

    const p1 = (await projectOf(admin.token, 'p1'))!;
    // admin: peran workspace Pengelola (punya proyek.manage_members) + Manajer proyek.
    await push(admin.token, [{
      c: 'projects', id: 'p1', data: {
        ...p1,
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: admin.me, role: 'manager' },
          { userId: member.me, role: 'viewer' },
        ],
      },
    }]).expect(200);
    expect(rolesMap((await projectOf(owner.token, 'p1'))!)[member.me]).toBe('viewer');

    const p1b = (await projectOf(admin.token, 'p1'))!;
    const invalid = await push(admin.token, [{
      c: 'projects', id: 'p1', data: {
        ...p1b,
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: admin.me, role: 'manager' },
          { userId: member.me, role: 'boss' },
        ],
      },
    }]).expect(422);
    expect(invalid.body.message).toContain('Peran anggota proyek tidak valid');

    const noManager = await push(admin.token, [{
      c: 'projects', id: 'p1', data: {
        ...p1b,
        members: [
          { userId: owner.me, role: 'member' },
          { userId: admin.me, role: 'member' },
          { userId: member.me, role: 'viewer' },
        ],
      },
    }]).expect(422);
    expect(noManager.body.message).toContain('minimal satu Manajer');

    // Admin workspace yang hanya Anggota proyek tidak boleh mengubah anggota.
    await push(owner.token, [projectRec('p2', {
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: admin.me, role: 'member' },
        { userId: member.me, role: 'member' },
      ],
    })]).expect(200);
    const p2 = (await projectOf(admin.token, 'p2'))!;
    await push(admin.token, [{
      c: 'projects', id: 'p2', data: {
        ...p2,
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: admin.me, role: 'member' },
          { userId: member.me, role: 'viewer' },
        ],
      },
    }]).expect(403);
  });

  it('sinkron memberIds saja mempertahankan peran lama; anggota baru default Anggota', async () => {
    const { owner, admin, member } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', {
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: member.me, role: 'viewer' },
      ],
    })]).expect(200);

    const p = (await projectOf(owner.token, 'p1'))!;
    const { members: _members, myRole: _myRole, ...rest } = p;
    await push(owner.token, [{
      c: 'projects', id: 'p1', data: { ...rest, memberIds: [owner.me, member.me, admin.me] },
    }]).expect(200);

    const after = (await projectOf(owner.token, 'p1'))!;
    expect(rolesMap(after)).toMatchObject({
      [owner.me]: 'manager',
      [member.me]: 'viewer', // peran lama dipertahankan
      [admin.me]: 'member', // anggota baru default Anggota
    });
    expect(after.ownerId).toBe(owner.me);
  });

  it('mengirim ulang data proyek tanpa mengubah anggota tidak perlu proyek.manage_members; mengubah peran perlu', async () => {
    const { owner, member } = await team();
    await push(owner.token, [projectRec('p1', {
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: member.me, role: 'manager' },
      ],
    })]).expect(200);

    const seen = (await projectOf(member.token, 'p1'))!;
    expect(seen.myRole).toBe('manager');
    // Anggota workspace (punya proyek.manage, tanpa proyek.manage_members) + Manajer proyek boleh ganti nama.
    await push(member.token, [{ c: 'projects', id: 'p1', data: { ...seen, name: 'Nama Baru' } }]).expect(200);
    expect((await projectOf(owner.token, 'p1'))!.name).toBe('Nama Baru');

    const updated = (await projectOf(member.token, 'p1'))!;
    const denied = await push(member.token, [{
      c: 'projects', id: 'p1', data: {
        ...updated,
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: member.me, role: 'viewer' },
        ],
      },
    }]).expect(403);
    expect(denied.body.message).toContain('mengatur anggota proyek');
  });

  it('pembuat proyek dan Pemilik workspace selalu Manajer', async () => {
    const { owner, admin, member } = await teamWithAdmin();

    // Pembuat (admin) mengirim dirinya sebagai viewer → tetap dipaksa Manajer.
    await push(admin.token, [projectRec('p1', {
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: admin.me, role: 'viewer' },
        { userId: member.me, role: 'viewer' },
      ],
    })]).expect(200);
    const dbP1 = await prisma.projects.findFirst({ where: { rid: 'p1' } });
    expect(dbP1?.owner_id).toBe(BigInt(admin.id));
    expect(await projectOf(admin.token, 'p1')).toMatchObject({ ownerId: admin.me, myRole: 'manager' });
    expect(rolesMap((await projectOf(owner.token, 'p1'))!)[admin.me]).toBe('manager');

    // Pemilik workspace: baris proyeknya viewer, tetapi tetap Manajer (bypass).
    await push(admin.token, [projectRec('p2', {
      members: [
        { userId: admin.me, role: 'manager' },
        { userId: owner.me, role: 'viewer' },
      ],
    })]).expect(200);
    const dbP2 = await prisma.projects.findFirst({ where: { rid: 'p2' } });
    const ownerRow = await prisma.project_members.findUnique({
      where: { project_id_user_id: { project_id: dbP2!.id, user_id: BigInt(owner.id) } },
    });
    expect(ownerRow?.role).toBe('viewer');
    expect(await projectOf(owner.token, 'p2')).toMatchObject({ myRole: 'manager' });

    const p2seen = (await projectOf(owner.token, 'p2'))!;
    await push(owner.token, [{ c: 'projects', id: 'p2', data: { ...p2seen, name: 'Diubah Pemilik' } }]).expect(200);
    expect((await projectOf(admin.token, 'p2'))!.name).toBe('Diubah Pemilik');
  });

  it('memindahkan tugas memeriksa peran proyek asal dan tujuan', async () => {
    const { owner, member } = await team();
    await push(owner.token, [
      projectRec('p1', {
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: member.me, role: 'member' },
        ],
      }),
      projectRec('p2', {
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: member.me, role: 'viewer' },
        ],
      }),
      taskRec('t1', 'p1', { createdBy: owner.me }),
      taskRec('t2', 'p2', { createdBy: owner.me }),
    ]).expect(200);

    expect((await projectOf(member.token, 'p1'))!.myRole).toBe('member');
    expect((await projectOf(member.token, 'p2'))!.myRole).toBe('viewer');

    const tasks = (await pull(member.token).expect(200)).body.collections.tasks as any[];
    const t1 = tasks.find((t) => t.id === 't1');
    const t2 = tasks.find((t) => t.id === 't2');

    const movedDenied = await push(member.token, [{ c: 'tasks', id: 't1', data: { ...t1, projectId: 'p2' } }]).expect(403);
    expect(movedDenied.body.message).toContain('akses baca');
    await push(member.token, [{ c: 'tasks', id: 't2', data: { ...t2, projectId: 'p1' } }]).expect(403);
    // Mengubah status di proyek sendiri tetap boleh.
    await push(member.token, [{ c: 'tasks', id: 't1', data: { ...t1, status: 'done' } }]).expect(200);
  });

  it('scope_assigned + peran proyek: hanya proyek anggota yang tampil dan Penonton tetap ditolak menulis', async () => {
    const { owner, member } = await team();
    const role = (await post('/api/roles', owner.token, {
      name: 'Anggota Terbatas',
      permissions: ['proyek.view', 'proyek.manage', 'proyek.scope_assigned'],
    }).expect(201)).body.role;
    await patch(`/api/members/${member.id}`, owner.token, { roleId: role.id }).expect(200);
    await push(owner.token, [
      projectRec('p1', {
        members: [
          { userId: owner.me, role: 'manager' },
          { userId: member.me, role: 'viewer' },
        ],
      }),
      projectRec('p2', { members: [{ userId: owner.me, role: 'manager' }] }),
      taskRec('t1', 'p1', { createdBy: owner.me }),
      taskRec('t2', 'p2', { createdBy: owner.me }),
    ]).expect(200);

    const seen = await pull(member.token).expect(200);
    expect(seen.body.permissions).toContain('proyek.scope_assigned');
    expect(seen.body.collections.projects.map((p: any) => p.id)).toEqual(['p1']);
    expect(seen.body.collections.tasks.map((t: any) => t.id)).toEqual(['t1']);
    expect(seen.body.collections.projects[0].myRole).toBe('viewer');

    const blocked = await push(member.token, [taskRec('t3', 'p1', { createdBy: member.me })]).expect(403);
    expect(blocked.body.message).toContain('akses baca');
    await push(member.token, [taskRec('t4', 'p2', { createdBy: member.me })]).expect(403);
    await push(member.token, [projectRec('p2', { name: 'Bobol' })]).expect(403);
  });

  it('backfill peran proyek mengisi owner_id dan memastikan pembuat Manajer secara idempoten', async () => {
    const { owner, member } = await team();
    const wsId = BigInt(owner.workspaceId);

    const pMember = await prisma.projects.create({
      data: { workspace_id: wsId, rid: 'p-old-m', name: 'Lama Anggota', status: 'active' },
    });
    await prisma.project_members.create({
      data: { project_id: pMember.id, user_id: BigInt(member.id), role: 'viewer' },
    });

    const pTask = await prisma.projects.create({
      data: { workspace_id: wsId, rid: 'p-old-t', name: 'Lama Tugas', status: 'active' },
    });
    await prisma.tasks.create({
      data: {
        workspace_id: wsId, project_id: pTask.id, rid: 't-old', title: 'Tugas lama', created_by: BigInt(member.id),
      },
    });

    const first = await backfillProjectRoles();
    expect(first).toMatchObject({ projects: 2, ownersFixed: 2, managersEnsured: 2 });

    const a = await prisma.projects.findUnique({ where: { id: pMember.id } });
    const b = await prisma.projects.findUnique({ where: { id: pTask.id } });
    expect(a?.owner_id).toBe(BigInt(member.id));
    expect(b?.owner_id).toBe(BigInt(member.id));

    const rows = await prisma.project_members.findMany({
      where: { project_id: { in: [pMember.id, pTask.id] }, user_id: BigInt(member.id) },
    });
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.role === 'manager')).toBe(true);

    expect(await backfillProjectRoles()).toMatchObject({ ownersFixed: 0, managersEnsured: 0 });
  });

  it('istilah peran bawaan workspace: Pemilik & Pengelola (kunci API tetap owner/admin)', async () => {
    const { owner, member: admin } = await team('admin');
    const roles = (await request(app).get('/api/roles').set(auth(owner.token)).expect(200)).body.roles as any[];
    expect(roles.find((r) => r.key === 'owner')).toMatchObject({ name: 'Pemilik' });
    expect(roles.find((r) => r.key === 'admin')).toMatchObject({ name: 'Pengelola' });

    const meAdmin = await request(app).get('/api/auth/me').set(auth(admin.token)).expect(200);
    expect(meAdmin.body.user).toMatchObject({ role: 'admin', role_name: 'Pengelola' });
  });
});
