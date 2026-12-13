import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db';
import { openExistingProjects } from '../src/services/projectAccess';
import { app, auth, pull, push, resetDb, setPlan, signUp, team } from './helpers';

beforeEach(resetDb);

const proj = (id: string, memberIds: string[], extra: Record<string, unknown> = {}) => ({ c: 'projects', id, data: { id, name: `Proyek ${id}`, status: 'active', memberIds, ...extra } });
const task = (id: string, projectId: string, createdBy: string) => ({ c: 'tasks', id, data: { id, title: `Tugas ${id}`, projectId, createdBy } });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

/** Pemilik punya proyek "umkm" (anggota ditambahkan) dan "rahasia" (tidak). */
async function setup(role: 'member' | 'admin' = 'member') {
  const { owner, member } = await team(role);
  await push(owner.token, [{ c: 'projects', id: 'p1', data: null }]).expect(200); // proyek tim bawaan helper tidak dipakai di sini
  await push(owner.token, [
    proj('umkm', [owner.me, member.me]), proj('rahasia', [owner.me]),
    task('t-umkm', 'umkm', owner.me), task('t-rahasia', 'rahasia', owner.me),
    { c: 'comments', id: 'c-umkm', data: { id: 'c-umkm', taskId: 't-umkm', userId: owner.me, content: 'ok' } },
    { c: 'comments', id: 'c-rahasia', data: { id: 'c-rahasia', taskId: 't-rahasia', userId: owner.me, content: 'RAHASIA' } },
  ]).expect(200);
  return { owner, member };
}

describe('akses per proyek', () => {
  it('anggota hanya menerima proyek yang diikutinya beserta tugas dan komentarnya', async () => {
    const { member } = await setup();
    const res = await pull(member.token).expect(200);
    const c = res.body.collections;
    expect(ids(c.projects)).toEqual(['umkm']);
    expect(ids(c.tasks)).toEqual(['t-umkm']);
    expect(ids(c.comments)).toEqual(['c-umkm']);
    expect(JSON.stringify(res.body)).not.toContain('RAHASIA');
    expect(JSON.stringify(res.body)).not.toContain('Proyek rahasia');
  });

  it('pemilik dan admin tetap melihat semua proyek', async () => {
    const { owner, member: admin } = await setup('admin');
    expect(ids((await pull(owner.token)).body.collections.projects)).toEqual(['rahasia', 'umkm']);
    expect(ids((await pull(admin.token)).body.collections.projects)).toEqual(['rahasia', 'umkm']);
  });

  it('anggota tidak bisa menulis ke proyek yang bukan miliknya, walau lewat perintah langsung', async () => {
    const { owner, member } = await setup();
    await push(member.token, [task('t-baru', 'rahasia', member.me)]).expect(403);
    await push(member.token, [{ c: 'tasks', id: 't-rahasia', data: { id: 't-rahasia', title: 'Diubah', projectId: 'rahasia', createdBy: owner.me } }]).expect(403);
    await push(member.token, [{ c: 'tasks', id: 't-umkm', data: { id: 't-umkm', title: 'Pindah', projectId: 'rahasia', createdBy: owner.me } }]).expect(403);
    await push(member.token, [{ c: 'comments', id: 'c-x', data: { id: 'c-x', taskId: 't-rahasia', userId: member.me, content: 'x' } }]).expect(403);
    await push(member.token, [proj('rahasia', [owner.me, member.me], { name: 'Diambil alih' })]).expect(403);
    await push(member.token, [{ c: 'timeEntries', id: 'te', data: { id: 'te', userId: member.me, projectId: 'rahasia', durationSeconds: 60 } }]).expect(403);
    await request(app).post('/api/integrations/ai/summarize').set(auth(member.token)).send({ projectId: 'rahasia' }).expect(404);

    // Di proyeknya sendiri tetap bebas bekerja.
    await push(member.token, [task('t-saya', 'umkm', member.me)]).expect(200);
    await push(member.token, [{ c: 'comments', id: 'c-saya', data: { id: 'c-saya', taskId: 't-umkm', userId: member.me, content: 'halo' } }]).expect(200);
    expect(ids((await pull(owner.token)).body.collections.projects.filter((p: { name: string }) => p.name === 'Diambil alih'))).toEqual([]);
  });

  it('dikeluarkan dari proyek: langsung tidak terlihat lagi', async () => {
    const { owner, member } = await setup();
    await push(owner.token, [proj('umkm', [owner.me])]).expect(200);
    expect((await pull(member.token)).body.collections.projects).toEqual([]);
    expect((await pull(member.token)).body.collections.tasks).toEqual([]);
  });

  it('anggota biasa tidak bisa menambah orang ke proyek orang lain (diabaikan server)', async () => {
    const { owner, member } = await setup();
    const other = await team();
    await push(member.token, [proj('umkm', [owner.me, member.me, other.member.me])]).expect(200);
    const p = (await pull(owner.token)).body.collections.projects.find((x: { id: string }) => x.id === 'umkm');
    expect(p.memberIds.sort()).toEqual([owner.me, member.me].sort());
  });

  it('pembuat proyek: otomatis anggota & pemilik proyek, boleh mengatur anggotanya; orang luar workspace ditolak', async () => {
    const { owner, member } = await setup();
    await setPlan(owner.workspaceId, 'pro'); // lebih dari 3 proyek aktif
    const outsider = await signUp('Luar');
    await push(member.token, [proj('punyaku', [])]).expect(200);
    let p = (await pull(member.token)).body.collections.projects.find((x: { id: string }) => x.id === 'punyaku');
    expect(p).toMatchObject({ memberIds: [member.me], ownerId: member.me });
    // ownerId dari klien tidak dipercaya
    await push(owner.token, [proj('palsu', [owner.me], { ownerId: member.me })]).expect(200);
    expect((await pull(owner.token)).body.collections.projects.find((x: { id: string }) => x.id === 'palsu').ownerId).toBe(owner.me);

    await push(member.token, [proj('punyaku', [member.me, owner.me, outsider.me])]).expect(200);
    p = (await pull(owner.token)).body.collections.projects.find((x: { id: string }) => x.id === 'punyaku');
    expect(p.memberIds.sort()).toEqual([member.me, owner.me].sort());
  });

  it('proyek lama dibuka untuk semua anggota sekali saja', async () => {
    const { owner, member } = await setup();
    await setPlan(owner.workspaceId, 'pro'); // lebih dari 3 proyek aktif
    await push(owner.token, [proj('lama', [owner.me])]).expect(200);
    await prisma.platform_settings.deleteMany({ where: { key: 'project_access_v1' } });
    expect(await openExistingProjects()).toBeGreaterThan(0);
    expect(ids((await pull(member.token)).body.collections.projects)).toEqual(['lama', 'rahasia', 'umkm']);
    await push(owner.token, [proj('baru', [owner.me])]).expect(200);
    expect(await openExistingProjects()).toBe(0);
    expect(ids((await pull(member.token)).body.collections.projects)).not.toContain('baru');
  });
});
