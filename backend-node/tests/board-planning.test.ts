import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db';
import { pull, push, resetDb, teamWithAdmin, useDefaultPlan } from './helpers';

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
const sprintRec = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({
  c: 'sprints', id, data: { id, projectId, name: `Sprint ${id}`, goal: '', startDate: '2026-01-01', endDate: '2026-01-14', status: 'planned', ...extra },
});
const filterRec = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({
  c: 'savedFilters', id, data: { id, projectId, name: `Filter ${id}`, query: { status: 'todo' }, isShared: false, ...extra },
});

async function projectOf(token: string, id = 'p1'): Promise<any> {
  const res = await pull(token).expect(200);
  return (res.body.collections.projects as any[]).find((p) => p.id === id);
}
async function tasksOf(token: string): Promise<any[]> {
  return (await pull(token).expect(200)).body.collections.tasks;
}
async function sprintsOf(token: string): Promise<any[]> {
  return (await pull(token).expect(200)).body.collections.sprints;
}
async function filtersOf(token: string): Promise<any[]> {
  return (await pull(token).expect(200)).body.collections.savedFilters;
}

describe('pengaturan papan proyek', () => {
  it('menyimpan sakelar Epic/Sprint, swimlane, dan batas WIP; nilai tidak valid ditolak', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', {
      enableEpics: true,
      enableSprints: true,
      boardSwimlane: 'epic',
      wipLimits: { todo: 3, in_progress: 2, review: 0 },
    })]).expect(200);
    expect(await projectOf(owner.token)).toMatchObject({
      enableEpics: true,
      enableSprints: true,
      boardSwimlane: 'epic',
      wipLimits: { todo: 3, in_progress: 2 },
    });

    const p = await projectOf(owner.token);
    for (const bad of [
      { boardSwimlane: 'status' },
      { enableEpics: 'ya' },
      { enableSprints: 1 },
      { wipLimits: ['bukan objek'] },
      { wipLimits: { in_progress: -1 } },
      { wipLimits: { in_progress: 1.5 } },
      { wipLimits: { sampah: 2 } },
    ]) {
      await push(owner.token, [{ c: 'projects', id: 'p1', data: { ...p, ...bad } }]).expect(403);
    }
    // Bawaan aman untuk proyek lama tanpa field baru.
    expect(await projectOf(owner.token, 'p1')).toMatchObject({ enableEpics: true });
  });

  it('proyek tanpa pengaturan tetap kompatibel: field baru bernilai bawaan', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1')]).expect(200);
    expect(await projectOf(owner.token)).toMatchObject({
      enableEpics: false, enableSprints: false, boardSwimlane: 'none', wipLimits: {},
    });
  });

  it('Anggota proyek tidak bisa mengubah pengaturan proyek; Manajer bisa', async () => {
    const { owner, admin, member } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', {
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: admin.me, role: 'member' },
        { userId: member.me, role: 'member' },
      ],
    })]).expect(200);
    const p = await projectOf(owner.token);
    await push(admin.token, [{ c: 'projects', id: 'p1', data: { ...p, enableEpics: true } }]).expect(403);
    await push(owner.token, [{ c: 'projects', id: 'p1', data: { ...p, enableEpics: true } }]).expect(200);
  });
});

describe('jenis tugas & Epic', () => {
  it('Epic harus diaktifkan; jenis tugas tervalidasi; Epic harus seproyek & sejenis', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1')]).expect(200);
    await push(owner.token, [taskRec('t1', 'p1', { type: 'epic', createdBy: owner.me })]).expect(403);
    await push(owner.token, [taskRec('t1', 'p1', { type: 'aneh', createdBy: owner.me })]).expect(403);
    await push(owner.token, [taskRec('t1', 'p1', { type: 'bug', createdBy: owner.me })]).expect(200);

    const p = await projectOf(owner.token);
    await push(owner.token, [{ c: 'projects', id: 'p1', data: { ...p, enableEpics: true } }]).expect(200);
    await push(owner.token, [taskRec('e1', 'p1', { type: 'epic', createdBy: owner.me })]).expect(200);
    await push(owner.token, [taskRec('t2', 'p1', { type: 'story', epicId: 'e1', createdBy: owner.me })]).expect(200);
    expect((await tasksOf(owner.token)).find((t) => t.id === 't2')).toMatchObject({ type: 'story', epicId: 'e1' });

    // Bukan epic, diri sendiri, proyek lain.
    await push(owner.token, [taskRec('t3', 'p1', { epicId: 't1', createdBy: owner.me })]).expect(403);
    await push(owner.token, [taskRec('t1', 'p1', { type: 'task', createdBy: owner.me })]).expect(200); // t1 tidak dipakai epic
    await push(owner.token, [taskRec('e2', 'p1', { type: 'epic', epicId: 'e2', createdBy: owner.me })]).expect(403);
    await push(owner.token, [projectRec('p2', { enableEpics: true }), taskRec('e3', 'p2', { type: 'epic', createdBy: owner.me })]).expect(200);
    await push(owner.token, [taskRec('t4', 'p1', { epicId: 'e3', createdBy: owner.me })]).expect(403);
  });

  it('epic + tugas anak bisa dibuat dalam satu push, dan relasi berputar ditolak', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [
      projectRec('p1', { enableEpics: true }),
      taskRec('e1', 'p1', { type: 'epic', createdBy: owner.me }),
      taskRec('t1', 'p1', { epicId: 'e1', createdBy: owner.me }),
    ]).expect(200);
    expect((await tasksOf(owner.token)).find((t) => t.id === 't1')?.epicId).toBe('e1');

    await push(owner.token, [taskRec('e2', 'p1', { type: 'epic', epicId: 'e1', createdBy: owner.me })]).expect(200);
    const e1 = (await tasksOf(owner.token)).find((t) => t.id === 'e1');
    await push(owner.token, [taskRec('e1', 'p1', { ...e1, epicId: 'e2' })]).expect(403);
  });

  it('epic yang masih dirujuk tidak bisa diubah menjadi jenis lain', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [
      projectRec('p1', { enableEpics: true }),
      taskRec('e1', 'p1', { type: 'epic', createdBy: owner.me }),
      taskRec('t1', 'p1', { epicId: 'e1', createdBy: owner.me }),
    ]).expect(200);
    const e1 = (await tasksOf(owner.token)).find((t) => t.id === 'e1');
    const denied = await push(owner.token, [taskRec('e1', 'p1', { ...e1, type: 'task' })]).expect(403);
    expect(denied.body.message).toContain('masih dipakai');

    await push(owner.token, [taskRec('t1', 'p1', { epicId: '', createdBy: owner.me })]).expect(200);
    await push(owner.token, [taskRec('e1', 'p1', { ...e1, type: 'task' })]).expect(200);
  });
});

describe('Sprint & Backlog', () => {
  it('satus aktif per proyek, validasi status/tanggal, dan penugasan sprint harus seproyek & aktif', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', { enableSprints: true }), projectRec('p2', { enableSprints: true })]).expect(200);
    await push(owner.token, [sprintRec('s1', 'p1', { status: 'active' })]).expect(200);
    await push(owner.token, [sprintRec('s2', 'p1', { status: 'active' })]).expect(403);
    await push(owner.token, [sprintRec('s2', 'p1', { status: 'active' }), sprintRec('s3', 'p1', { status: 'active' })]).expect(403);
    await push(owner.token, [sprintRec('s2', 'p1', { status: 'aneh' })]).expect(403);
    await push(owner.token, [sprintRec('s2', 'p1', { startDate: '2026-02-30' })]).expect(403);
    await push(owner.token, [sprintRec('s2', 'p1', { startDate: '2026-02-10', endDate: '2026-02-01' })]).expect(403);
    await push(owner.token, [sprintRec('s2', 'p1', { status: 'planned' })]).expect(200);

    await push(owner.token, [taskRec('t1', 'p1', { sprintId: 's1', createdBy: owner.me })]).expect(200);
    await push(owner.token, [taskRec('t2', 'p1', { sprintId: 's2', createdBy: owner.me })]).expect(200);
    await push(owner.token, [taskRec('t3', 'p1', { sprintId: 'sX', createdBy: owner.me })]).expect(403);
    await push(owner.token, [sprintRec('sB', 'p2')]).expect(200);
    await push(owner.token, [taskRec('t4', 'p1', { sprintId: 'sB', createdBy: owner.me })]).expect(403);

    // Backlog = sprintId kosong.
    await push(owner.token, [taskRec('t0', 'p1', { createdBy: owner.me })]).expect(200);
    expect((await tasksOf(owner.token)).find((t) => t.id === 't0')?.sprintId).toBe('');
  });

  it('sprint harus diaktifkan sebelum tugas bisa ditugaskan ke sprint', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1')]).expect(200);
    await push(owner.token, [sprintRec('s1', 'p1')]).expect(200);
    await push(owner.token, [taskRec('t1', 'p1', { sprintId: 's1', createdBy: owner.me })]).expect(403);
  });

  it('Complete Sprint mengembalikan tugas belum selesai ke Backlog; tugas rampung tetap menyimpan sprint', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [
      projectRec('p1', { enableSprints: true }),
      sprintRec('s1', 'p1', { status: 'active' }),
    ]).expect(200);
    await push(owner.token, [
      taskRec('t1', 'p1', { sprintId: 's1', status: 'in_progress', createdBy: owner.me }),
      taskRec('t2', 'p1', { sprintId: 's1', status: 'done', createdBy: owner.me }),
    ]).expect(200);
    const s1 = (await sprintsOf(owner.token)).find((s) => s.id === 's1');
    await push(owner.token, [{ c: 'sprints', id: 's1', data: { ...s1, status: 'completed' } }]).expect(200);

    const tasks = await tasksOf(owner.token);
    expect(tasks.find((t) => t.id === 't1')?.sprintId).toBe('');
    expect(tasks.find((t) => t.id === 't2')?.sprintId).toBe('s1');
    expect((await sprintsOf(owner.token)).find((s) => s.id === 's1')?.status).toBe('completed');

    await push(owner.token, [taskRec('t3', 'p1', { sprintId: 's1', createdBy: owner.me })]).expect(403);
    // Tugas rampung yang tetap di sprint selesai masih boleh diperbarui tanpa menugaskan ulang.
    const t2 = tasks.find((t) => t.id === 't2');
    await push(owner.token, [taskRec('t2', 'p1', { ...t2, title: 'Judul baru' })]).expect(200);
  });

  it('hanya Manajer proyek yang bisa mengelola sprint; anggota tidak', async () => {
    const { owner, admin } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', {
      enableSprints: true,
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: admin.me, role: 'member' },
      ],
    })]).expect(200);
    await push(admin.token, [sprintRec('s1', 'p1')]).expect(403);
    await push(owner.token, [sprintRec('s1', 'p1')]).expect(200);
  });
});

describe('batas WIP', () => {
  it('menolak perpindahan yang melampaui batas dan menghitung perubahan dalam push yang sama', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', { wipLimits: { in_progress: 1 } })]).expect(200);
    await push(owner.token, [
      taskRec('t1', 'p1', { createdBy: owner.me }),
      taskRec('t2', 'p1', { createdBy: owner.me }),
    ]).expect(200);

    await push(owner.token, [taskRec('t1', 'p1', { title: 'Tugas t1', status: 'in_progress', createdBy: owner.me })]).expect(200);
    const denied = await push(owner.token, [taskRec('t2', 'p1', { title: 'Tugas t2', status: 'in_progress', createdBy: owner.me })]).expect(403);
    expect(denied.body.message).toContain('Batas WIP');

    // Dua tugas masuk ke status yang sama sekaligus (mis. aksi massal) ditolak.
    await push(owner.token, [
      taskRec('t1', 'p1', { status: 'todo', createdBy: owner.me }),
      taskRec('t2', 'p1', { status: 'todo', createdBy: owner.me }),
    ]).expect(200);
    await push(owner.token, [
      taskRec('t1', 'p1', { status: 'in_progress', createdBy: owner.me }),
      taskRec('t2', 'p1', { status: 'in_progress', createdBy: owner.me }),
    ]).expect(403);

    // Satu keluar, satu masuk dalam push yang sama: boleh.
    await push(owner.token, [taskRec('t1', 'p1', { status: 'in_progress', createdBy: owner.me })]).expect(200);
    await push(owner.token, [
      taskRec('t1', 'p1', { status: 'todo', createdBy: owner.me }),
      taskRec('t2', 'p1', { status: 'in_progress', createdBy: owner.me }),
    ]).expect(200);
    const tasks = await tasksOf(owner.token);
    expect(tasks.find((t) => t.id === 't1')?.status).toBe('todo');
    expect(tasks.find((t) => t.id === 't2')?.status).toBe('in_progress');

    // Mengubah judul tugas di status penuh tidak memicu penolakan WIP.
    await push(owner.token, [taskRec('t2', 'p1', { title: 'Diubah', status: 'in_progress', createdBy: owner.me })]).expect(200);
  });

  it('membuat tugas baru di status yang sudah penuh ditolak', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', { wipLimits: { todo: 1 } })]).expect(200);
    await push(owner.token, [taskRec('t1', 'p1', { createdBy: owner.me })]).expect(200);
    await push(owner.token, [taskRec('t2', 'p1', { createdBy: owner.me })]).expect(403);
  });
});

describe('filter tersimpan & riwayat terstruktur', () => {
  it('filter pribadi hanya terlihat pembuat/Manajer; filter bersama terlihat semua; penonton tidak bisa menulis', async () => {
    const { owner, admin, member } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1', {
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: admin.me, role: 'member' },
        { userId: member.me, role: 'member' },
      ],
    })]).expect(200);

    await push(owner.token, [
      filterRec('fPriv', 'p1', { createdBy: owner.me }),
      filterRec('fShared', 'p1', { isShared: true, createdBy: owner.me }),
    ]).expect(200);
    expect((await filtersOf(owner.token)).map((f) => f.id).sort()).toEqual(['fPriv', 'fShared']);
    expect((await filtersOf(admin.token)).map((f) => f.id)).toEqual(['fShared']);
    expect((await filtersOf(member.token)).map((f) => f.id)).toEqual(['fShared']);

    // Anggota proyek boleh membuat filter bersama; pembuat dipertahankan server.
    await push(admin.token, [filterRec('fAdmin', 'p1', { isShared: true, createdBy: admin.me })]).expect(200);
    const fAdmin = (await filtersOf(owner.token)).find((f) => f.id === 'fAdmin');
    expect(fAdmin).toMatchObject({ createdBy: admin.me, isShared: true });
    await push(owner.token, [{ c: 'savedFilters', id: 'fAdmin', data: { ...fAdmin, name: 'Nama baru', createdBy: member.me } }]).expect(200);
    expect((await filtersOf(owner.token)).find((f) => f.id === 'fAdmin')).toMatchObject({ name: 'Nama baru', createdBy: admin.me });

    // Filter pribadi orang lain tidak bisa diubah anggota non-manajer, Manajer boleh.
    await push(owner.token, [filterRec('fPrivAdmin', 'p1', { createdBy: admin.me })]).expect(200);
    await push(member.token, [{ c: 'savedFilters', id: 'fPrivAdmin', data: { ...filterRec('fPrivAdmin', 'p1'), name: 'Bobol', createdBy: member.me } }]).expect(403);
    await push(owner.token, [{ c: 'savedFilters', id: 'fPrivAdmin', data: { ...filterRec('fPrivAdmin', 'p1'), name: 'Diubah manajer', createdBy: owner.me } }]).expect(200);

    // Validasi nama/query.
    await push(owner.token, [filterRec('fBad', 'p1', { name: '   ' })]).expect(403);
    await push(owner.token, [{ c: 'savedFilters', id: 'fBad', data: { id: 'fBad', projectId: 'p1', name: 'X', query: ['bukan objek'] } }]).expect(403);

    // Penonton proyek tidak dapat membuat filter.
    const p = await projectOf(owner.token);
    await push(owner.token, [{ c: 'projects', id: 'p1', data: {
      ...p,
      members: [
        { userId: owner.me, role: 'manager' },
        { userId: admin.me, role: 'member' },
        { userId: member.me, role: 'viewer' },
      ],
    } }]).expect(200);
    await push(member.token, [filterRec('fViewer', 'p1', { isShared: true, createdBy: member.me })]).expect(403);
  });

  it('aktivitas menyimpan meta terstruktur dan mengembalikannya saat pull', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [projectRec('p1'), taskRec('t1', 'p1', { createdBy: owner.me })]).expect(200);
    await push(owner.token, [{
      c: 'activities', id: 'a1', data: {
        id: 'a1', userId: owner.me, projectId: 'p1', taskId: 't1', text: 'Status diubah',
        meta: { field: 'status', from: 'todo', to: 'in_progress' },
      },
    }]).expect(200);
    const res = await pull(owner.token).expect(200);
    const act = (res.body.collections.activities as any[]).find((a) => a.text === 'Status diubah');
    expect(act.meta).toEqual({ field: 'status', from: 'todo', to: 'in_progress' });
  });
});

describe('kompatibilitas data & persistensi', () => {
  it('tugas lama tanpa field baru tetap tersimpan dengan nilai bawaan', async () => {
    const { owner } = await teamWithAdmin();
    await push(owner.token, [taskRec('t1', 'p1', { createdBy: owner.me })]).expect(200);
    const db = await prisma.tasks.findFirst({ where: { rid: 't1' } });
    expect(db?.type).toBe('task');
    expect((await tasksOf(owner.token))[0]).toMatchObject({ type: 'task', epicId: '', sprintId: '' });
  });
});
