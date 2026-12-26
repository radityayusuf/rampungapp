import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db';
import { app, auth, pull, push, resetDb, team, teamWithAdmin, useDefaultPlan } from './helpers';

beforeEach(async () => {
  await resetDb();
  useDefaultPlan('bisnis');
});

const projectRec = (id: string, extra: Record<string, unknown> = {}) => ({
  c: 'projects', id, data: { id, name: `Proyek ${id}`, shortName: `P${id}`, status: 'active', ...extra },
});
const taskRec = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({
  c: 'tasks', id, data: { id, title: `Tugas ${id}`, projectId, ...extra },
});
const componentRec = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({
  c: 'components', id, data: { id, projectId, name: `Komponen ${id}`, description: '', ...extra },
});
const versionRec = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({
  c: 'versions', id, data: { id, projectId, name: `Versi ${id}`, description: '', status: 'unreleased', ...extra },
});
const filterRec = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({
  c: 'savedFilters', id, data: { id, projectId, name: `Filter ${id}`, query: { status: 'todo' }, isShared: true, ...extra },
});
const automationRec = (id: string, extra: Record<string, unknown> = {}) => ({
  c: 'automations', id, data: {
    id, name: `Otomasi ${id}`, trigger: 'task_created', action: 'notify_assignee', isActive: true, runCount: 0, ...extra,
  },
});

async function collectionsOf(token: string, key: string): Promise<any[]> {
  return (await pull(token).expect(200)).body.collections[key];
}
async function projectOf(token: string, id = 'p1'): Promise<any> {
  return (await collectionsOf(token, 'projects')).find((p) => p.id === id);
}

describe('komponen & versi rilis', () => {
  it('menyimpan komponen dan versi proyek; nama, status, tanggal, dan lead tervalidasi', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1')]).expect(200);

    await push(owner.token, [
      componentRec('c1', 'p1', { description: 'API pembayaran', leadId: owner.me }),
      versionRec('v1', 'p1', { startDate: '2026-01-01', releaseDate: '2026-02-01' }),
    ]).expect(200);

    const components = await collectionsOf(owner.token, 'components');
    const versions = await collectionsOf(owner.token, 'versions');
    expect(components.find((c) => c.id === 'c1')).toMatchObject({
      projectId: 'p1', name: 'Komponen c1', description: 'API pembayaran', leadId: owner.me,
    });
    expect(versions.find((v) => v.id === 'v1')).toMatchObject({
      projectId: 'p1', status: 'unreleased', startDate: '2026-01-01', releaseDate: '2026-02-01',
    });

    await push(owner.token, [componentRec('c2', 'p1', { name: '   ' })]).expect(403);
    await push(owner.token, [componentRec('c2', 'p1', { leadId: 'u99999' })]).expect(403);
    await push(owner.token, [componentRec('c2', 'pX')]).expect(403);

    await push(owner.token, [versionRec('v2', 'p1', { status: 'aneh' })]).expect(403);
    await push(owner.token, [versionRec('v2', 'p1', { releaseDate: '2026-02-30' })]).expect(403);
    await push(owner.token, [versionRec('v2', 'p1', { startDate: '2026-03-01', releaseDate: '2026-02-01' })]).expect(403);
    await push(owner.token, [versionRec('v2', 'p1', { status: 'released', releaseDate: '2026-02-10' })]).expect(200);
    expect((await collectionsOf(owner.token, 'versions')).find((v) => v.id === 'v2')?.status).toBe('released');
  });

  it('hanya Manajer proyek yang bisa mengelola komponen/versi', async () => {
    const { owner, admin } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', {
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: admin.me, role: 'member' },
      ],
    })]).expect(200);
    await push(admin.token, [componentRec('c1', 'p1')]).expect(403);
    await push(admin.token, [versionRec('v1', 'p1')]).expect(403);
    await push(owner.token, [componentRec('c1', 'p1'), versionRec('v1', 'p1')]).expect(200);
    const c1 = (await collectionsOf(owner.token, 'components')).find((c) => c.id === 'c1');
    await push(admin.token, [{ c: 'components', id: 'c1', data: { ...c1, name: 'Diubah' } }]).expect(403);
    await push(admin.token, [{ c: 'components', id: 'c1', data: null }]).expect(403);
  });
});

describe('story point, komponen, dan versi pada tugas', () => {
  it('menyimpan field baru dan menolak komponen/versi lintas proyek atau story point tidak valid', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [
      projectRec('p1'), projectRec('p2'),
      componentRec('c1', 'p1'), componentRec('c2', 'p2'),
      versionRec('v1', 'p1'), versionRec('v2', 'p2'),
    ]).expect(200);

    await push(owner.token, [taskRec('t1', 'p1', {
      storyPoints: 5, componentId: 'c1', fixVersionId: 'v1', createdBy: owner.me,
    })]).expect(200);
    expect((await collectionsOf(owner.token, 'tasks')).find((t) => t.id === 't1')).toMatchObject({
      storyPoints: 5, componentId: 'c1', fixVersionId: 'v1',
    });

    await push(owner.token, [taskRec('t2', 'p1', { storyPoints: 3.5, createdBy: owner.me })]).expect(200);
    expect((await collectionsOf(owner.token, 'tasks')).find((t) => t.id === 't2')?.storyPoints).toBe(3.5);

    await push(owner.token, [taskRec('t3', 'p1', { componentId: 'c2', createdBy: owner.me })]).expect(403);
    await push(owner.token, [taskRec('t3', 'p1', { fixVersionId: 'v2', createdBy: owner.me })]).expect(403);
    await push(owner.token, [taskRec('t3', 'p1', { storyPoints: -1, createdBy: owner.me })]).expect(403);
    await push(owner.token, [taskRec('t3', 'p1', { storyPoints: 10000, createdBy: owner.me })]).expect(403);
    await push(owner.token, [taskRec('t3', 'p1', { storyPoints: 'banyak', createdBy: owner.me })]).expect(403);

    // Tugas baru + komponen/versi dalam satu push.
    await push(owner.token, [
      componentRec('c3', 'p1'), versionRec('v3', 'p1'),
      taskRec('t4', 'p1', { componentId: 'c3', fixVersionId: 'v3', createdBy: owner.me }),
    ]).expect(200);
    expect((await collectionsOf(owner.token, 'tasks')).find((t) => t.id === 't4')).toMatchObject({
      componentId: 'c3', fixVersionId: 'v3',
    });
  });

  it('visibilitas komponen/versi mengikuti akses proyek pada pull', async () => {
    const { owner, member } = await team();
    await push(owner.token, [
      projectRec('p1', { memberIds: [owner.me] }),
      projectRec('p2', { memberIds: [owner.me, member.me] }),
      componentRec('c1', 'p1'), componentRec('c2', 'p2'),
      versionRec('v1', 'p1'), versionRec('v2', 'p2'),
    ]).expect(200);

    const role = (await request(app).post('/api/roles').set(auth(owner.token))
      .send({ name: 'Tamu Proyek', permissions: ['proyek.view', 'proyek.manage', 'proyek.scope_assigned'] })
      .expect(201)).body.role;
    await request(app).patch(`/api/members/${member.id}`).set(auth(owner.token))
      .send({ roleId: role.id }).expect(200);

    const seen = await pull(member.token).expect(200);
    expect(seen.body.collections.components.map((c: any) => c.id)).toEqual(['c2']);
    expect(seen.body.collections.versions.map((v: any) => v.id)).toEqual(['v2']);
  });
});

describe('filter tersimpan: papan & daftar', () => {
  it('menyimpan viewType/swimlane dan menolak nilai tidak valid', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1')]).expect(200);
    await push(owner.token, [
      filterRec('f1', 'p1', { viewType: 'board', swimlane: 'priority' }),
      filterRec('f2', 'p1', { viewType: 'list' }),
    ]).expect(200);
    const filters = await collectionsOf(owner.token, 'savedFilters');
    expect(filters.find((f) => f.id === 'f1')).toMatchObject({ viewType: 'board', swimlane: 'priority' });
    expect(filters.find((f) => f.id === 'f2')).toMatchObject({ viewType: 'list' });
    expect(filters.find((f) => f.id === 'f2')?.swimlane).toBeUndefined();

    await push(owner.token, [filterRec('f3', 'p1', { viewType: 'kanban' })]).expect(403);
    await push(owner.token, [filterRec('f3', 'p1', { viewType: 'board', swimlane: 'status' })]).expect(403);
  });
});

describe('otomasi diperluas', () => {
  it('pemicu, aksi, actionValue, kondisi, dan proyek tervalidasi', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1')]).expect(200);

    await push(owner.token, [automationRec('a1', {
      trigger: 'priority_changed',
      action: 'set_priority',
      actionValue: 'high',
      condition: { priority: 'low', type: 'bug', projectId: 'p1' },
      projectId: 'p1',
    })]).expect(200);
    const a1 = (await collectionsOf(owner.token, 'automations')).find((a) => a.id === 'a1');
    expect(a1).toMatchObject({
      trigger: 'priority_changed', action: 'set_priority', actionValue: 'high',
      condition: { priority: 'low', type: 'bug', projectId: 'p1' }, projectId: 'p1',
    });

    await push(owner.token, [automationRec('a2', {
      trigger: 'comment_added', action: 'set_status', actionValue: 'review', triggerValue: 'done',
    })]).expect(200);

    for (const bad of [
      { trigger: 'tidak_ada' },
      { action: 'hapus_semua' },
      { action: 'set_status', actionValue: 'selesai' },
      { action: 'set_priority', actionValue: 'urgent' },
      { action: 'set_status', actionValue: '' },
      { trigger: 'status_changed', triggerValue: 'backlog' },
      { condition: ['bukan objek'] },
      { condition: { priority: 'urgent' } },
      { condition: { type: 'tugas' } },
      { condition: { projectId: 'pX' } },
      { projectId: 'pX' },
    ]) {
      await push(owner.token, [automationRec('abad', bad)]).expect(403);
    }
  });

  it('kompatibel dengan penyimpanan lama: action_json.value dan action tetap terbaca', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [automationRec('legacy', {
      trigger: 'status_changed', triggerValue: 'done', action: 'set_priority_high',
    })]).expect(200);
    const legacy = (await collectionsOf(owner.token, 'automations')).find((a) => a.id === 'legacy');
    expect(legacy).toMatchObject({ trigger: 'status_changed', triggerValue: 'done', action: 'set_priority_high' });

    const row = await prisma.automation_rules.findFirst({ where: { rid: 'legacy' } });
    const action = JSON.parse(row?.action_json ?? '{}');
    expect(action).toMatchObject({ action: 'set_priority_high', value: 'done' });

    // Memperbarui actionValue tanpa mengirim triggerValue mempertahankan nilai pemicu lama.
    await push(owner.token, [automationRec('legacy', {
      trigger: 'status_changed', action: 'set_status', actionValue: 'review',
    })]).expect(200);
    const updated = (await collectionsOf(owner.token, 'automations')).find((a) => a.id === 'legacy');
    expect(updated).toMatchObject({
      trigger: 'status_changed', triggerValue: 'done', action: 'set_status', actionValue: 'review',
    });
  });
});
