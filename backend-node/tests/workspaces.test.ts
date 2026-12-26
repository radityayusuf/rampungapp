import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db';
import { app, auth, push, resetDb, signUp, task, team } from './helpers';

beforeEach(resetDb);

const W = (id: number) => ({ 'X-Workspace-Id': String(id) });
const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string, token: string, ws?: number) => {
  const r = request(app)[method](path).set(auth(token));
  return ws ? r.set(W(ws)) : r;
};
const emailOf = async (id: number) => (await prisma.users.findUnique({ where: { id: BigInt(id) } }))!.email;

async function joined(role: 'member' | 'admin' = 'member') {
  const a = await signUp('Andi');
  const b = await signUp('Budi');
  const t = (await api('post', '/api/invites', a.token).send({ email: await emailOf(b.id), role }).expect(201)).body.token;
  return { a, b, t };
}

describe('satu akun, banyak workspace', () => {
  it('akun yang sudah ada menerima undangan: bergabung tanpa kehilangan workspace miliknya', async () => {
    const { a, b, t } = await joined('admin');
    const info = (await request(app).get(`/api/invites/${t}`).expect(200)).body;
    expect(info).toMatchObject({ has_account: true, role: 'admin' });

    const acc = (await api('post', '/api/invites/accept', b.token).send({ token: t }).expect(200)).body;
    expect(acc.workspace_id).toBe(a.workspaceId);
    expect(acc.user).toMatchObject({ workspace_id: a.workspaceId, role: 'admin' });

    const list = (await api('get', '/api/workspaces', b.token).expect(200)).body.workspaces;
    expect(list.map((w: { id: number; role: string }) => [w.id, w.role]).sort()).toEqual([[a.workspaceId, 'admin'], [b.workspaceId, 'owner']].sort());
    await api('post', '/api/invites/accept', b.token).send({ token: t }).expect(200);
    expect(await prisma.workspace_members.count({ where: { user_id: BigInt(b.id) } })).toBe(2);
    expect((await api('get', '/api/members', a.token).expect(200)).body.members).toHaveLength(2);
  });

  it('data dan peran terpisah per workspace; dipilih lewat X-Workspace-Id', async () => {
    const { a, b, t } = await joined('member');
    await api('post', '/api/invites/accept', b.token).send({ token: t }).expect(200);
    await push(a.token, [task('ta', 'Milik A')]).expect(200);
    await api('post', '/api/sync', b.token, b.workspaceId).send({ changes: [{ c: 'tasks', id: 'tb', data: { id: 'tb', title: 'Milik B', projectId: 'p1', createdBy: `u${b.id}` } }] }).expect(200);

    const inA = (await api('get', '/api/sync', b.token, a.workspaceId).expect(200)).body;
    const inB = (await api('get', '/api/sync', b.token, b.workspaceId).expect(200)).body;
    expect(inA.collections.tasks.map((x: { id: string }) => x.id)).toEqual(['ta']);
    expect(inB.collections.tasks.map((x: { id: string }) => x.id)).toEqual(['tb']);
    expect([inA.role, inB.role]).toEqual(['member', 'owner']);

    await api('post', '/api/sync', b.token, a.workspaceId).send({ changes: [{ c: 'tasks', id: 'ta', data: null }] }).expect(403);
    await api('post', '/api/invites', b.token, a.workspaceId).send({ email: 'x@test.id', role: 'member' }).expect(403);
    await api('post', '/api/invites', b.token, b.workspaceId).send({ email: 'x@test.id', role: 'member' }).expect(201);
    const me = (await api('get', '/api/auth/me', b.token, a.workspaceId).expect(200)).body.user;
    expect(me).toMatchObject({ workspace_id: a.workspaceId, role: 'member' });
  });

  it('workspace yang bukan miliknya ditolak 403 NO_WORKSPACE; header rusak juga', async () => {
    const a = await signUp('A');
    const b = await signUp('B');
    for (const ws of [String(a.workspaceId), 'abc', '0', '-1']) {
      const r = await request(app).get('/api/sync').set(auth(b.token)).set('X-Workspace-Id', ws).expect(403);
      expect(r.body.code).toBe('NO_WORKSPACE');
    }
  });

  it('undangan untuk email lain ditolak; undangan bekas orang lain tidak bisa dipakai', async () => {
    const { a, b, t } = await joined();
    const c = await signUp('Cici');
    await api('post', '/api/invites/accept', c.token).send({ token: t }).expect(403);
    await api('post', '/api/invites/accept', b.token).send({ token: t }).expect(200);
    await api('post', '/api/invites/accept', c.token).send({ token: t }).expect(403);
    for (const bad of ['', 'tidakada', 123, null]) await api('post', '/api/invites/accept', b.token).send({ token: bad }).expect(422);
    expect(await prisma.workspace_members.count({ where: { workspace_id: BigInt(a.workspaceId) } })).toBe(2);
  });

  it('batas anggota paket tetap berlaku saat akun yang sudah ada bergabung', async () => {
    const a = await signUp('A');
    for (let i = 0; i < 4; i++) {
      const e = `m${i}@test.id`;
      const t = (await api('post', '/api/invites', a.token).send({ email: e, role: 'member' }).expect(201)).body.token;
      await signUp('M', { email: e, invite: t });
    }
    const late = await signUp('Telat');
    const t = (await prisma.invites.create({
      data: {
        workspace_id: BigInt(a.workspaceId),
        email: await emailOf(late.id),
        role: 'member',
        token: 'x'.repeat(32),
        expires_at: new Date(Date.now() + 86400_000),
      },
    })).token;
    await api('post', '/api/invites/accept', late.token).send({ token: t }).expect(402);
    expect(await prisma.workspace_members.count({ where: { workspace_id: BigInt(a.workspaceId) } })).toBe(5);
  });

  it('keluar dari workspace: anggota bisa, pemilik tidak; workspace bawaan berpindah', async () => {
    const { a, b, t } = await joined();
    await api('post', '/api/invites/accept', b.token).send({ token: t }).expect(200);
    expect(Number((await prisma.users.findUnique({ where: { id: BigInt(b.id) } }))!.default_workspace_id)).toBe(a.workspaceId);

    await api('post', `/api/workspaces/${b.workspaceId}/leave`, b.token).expect(422);
    const r = (await api('post', `/api/workspaces/${a.workspaceId}/leave`, b.token).expect(200)).body;
    expect(r.defaultWorkspaceId).toBe(b.workspaceId);
    await api('get', '/api/sync', b.token, a.workspaceId).expect(403);
    await api('post', `/api/workspaces/${a.workspaceId}/leave`, b.token).expect(404);
  });

  it('keluar dari workspace ikut membersihkan keanggotaan proyek di workspace itu', async () => {
    const { a, b } = await joined();
    await push(a.token, [{ c: 'projects', id: 'p1', data: { id: 'p1', name: 'Proyek A' } }]).expect(200);
    const t = (await api('post', '/api/invites', a.token).send({ email: await emailOf(b.id), role: 'member', projectId: 'p1', projectRole: 'viewer' }).expect(201)).body.token;
    await api('post', '/api/invites/accept', b.token).send({ token: t }).expect(200);
    const project = await prisma.projects.findFirst({ where: { workspace_id: BigInt(a.workspaceId), rid: 'p1' } });
    expect(await prisma.project_members.count({ where: { project_id: project!.id, user_id: BigInt(b.id) } })).toBe(1);

    await api('post', `/api/workspaces/${a.workspaceId}/leave`, b.token).expect(200);
    expect(await prisma.project_members.count({ where: { project_id: project!.id, user_id: BigInt(b.id) } })).toBe(0);
  });

  it('dikeluarkan dari satu-satunya workspace: mendapat workspace pribadi baru', async () => {
    const { owner, member } = await team();
    await api('delete', `/api/members/${member.id}`, owner.token).expect(200);
    const list = (await api('get', '/api/workspaces', member.token).expect(200)).body.workspaces;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ role: 'owner', current: true });
    expect(list[0].id).not.toBe(owner.workspaceId);
  });

  it('membuat workspace baru, menjadikannya bawaan; batas 10 milik sendiri', async () => {
    const a = await signUp('A');
    const ws = (await api('post', '/api/workspaces', a.token).send({ name: '  Klien Baru  ' }).expect(201)).body.workspace;
    expect(ws.name).toBe('Klien Baru');
    expect((await api('get', '/api/sync', a.token, ws.id).expect(200)).body).toMatchObject({ empty: true, role: 'owner' });
    expect(Number((await prisma.users.findUnique({ where: { id: BigInt(a.id) } }))!.default_workspace_id)).toBe(ws.id);

    await api('post', `/api/workspaces/${a.workspaceId}/default`, a.token).expect(200);
    expect(Number((await prisma.users.findUnique({ where: { id: BigInt(a.id) } }))!.default_workspace_id)).toBe(a.workspaceId);
    const other = await signUp('B');
    await api('post', `/api/workspaces/${other.workspaceId}/default`, a.token).expect(404);

    for (const bad of ['', '   ', 'x'.repeat(101), 5]) await api('post', '/api/workspaces', a.token).send({ name: bad }).expect(422);
    for (let i = 0; i < 8; i++) await api('post', '/api/workspaces', a.token).send({ name: `W${i}` }).expect(201);
    await api('post', '/api/workspaces', a.token).send({ name: 'Kesebelas' }).expect(422);
  });

  it('peran diubah pemilik hanya berlaku di workspace itu', async () => {
    const { a, b, t } = await joined();
    await api('post', '/api/invites/accept', b.token).send({ token: t }).expect(200);
    await api('patch', `/api/members/${b.id}`, a.token).send({ role: 'admin' }).expect(200);
    expect((await api('get', '/api/sync', b.token, a.workspaceId)).body.role).toBe('admin');
    expect((await api('get', '/api/sync', b.token, b.workspaceId)).body.role).toBe('owner');
    await api('patch', `/api/members/${b.id}`, a.token, b.workspaceId).send({ role: 'member' }).expect(403);
  });
});
