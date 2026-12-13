import { prisma } from '../db';

/**
 * Akses per proyek. Pemilik/admin/superadmin melihat semua proyek di workspace; anggota biasa hanya proyek
 * yang mencantumkan dirinya (project_members) atau yang ia buat (projects.owner_id).
 */
export const isManager = (user: { role: string }) => user.role === 'owner' || user.role === 'admin' || user.role === 'superadmin';

const norm = (rid: unknown) => (typeof rid === 'string' ? rid.trim().toLowerCase() : '');

/** rid proyek (huruf kecil) yang boleh dibuka pengguna ini; null = semua (pemilik/admin). */
export async function allowedProjects(user: { id: bigint; role: string }, workspaceId: bigint): Promise<Set<string> | null> {
  if (isManager(user)) return null;
  const rows = await prisma.projects.findMany({
    where: { workspace_id: workspaceId, deleted_at: null, OR: [{ owner_id: user.id }, { members: { some: { user_id: user.id } } }] },
    select: { id: true, rid: true },
  });
  return new Set(rows.map((r) => norm(r.rid ?? String(r.id))));
}

export const canOpenProject = (allowed: Set<string> | null, rid: unknown) => allowed === null || allowed.has(norm(rid));

type Obj = Record<string, any>;

/** Saring data tarikan untuk anggota biasa: hanya proyek yang diikutinya beserta isinya. */
export function filterCollections(out: Record<string, Obj[]>, allowed: Set<string> | null, me: string): void {
  if (allowed === null) return;
  const ok = (rid: unknown) => allowed.has(norm(rid));
  out.projects = out.projects.filter((p) => ok(p.id));
  const tasks = new Set<string>();
  out.tasks = out.tasks.filter((t) => {
    const keep = ok(t.projectId);
    if (keep) tasks.add(norm(t.id));
    return keep;
  });
  const taskOk = (rid: unknown) => tasks.has(norm(rid));
  out.comments = out.comments.filter((c) => taskOk(c.taskId));
  out.activities = out.activities.filter((a) => (a.projectId ? ok(a.projectId) : a.taskId ? taskOk(a.taskId) : true));
  out.notifications = out.notifications.filter((n) => n.userId === me && (!n.taskId || taskOk(n.taskId)));
  out.timeEntries = out.timeEntries.filter((e) => (e.projectId ? ok(e.projectId) : e.userId === me));
}

/** Proyek tempat sebuah tugas berada (rid), atau null. */
export async function projectOfTask(workspaceId: bigint, taskRid: unknown): Promise<string | null> {
  if (typeof taskRid !== 'string' || !taskRid) return null;
  const t = await prisma.tasks.findFirst({ where: { workspace_id: workspaceId, rid: taskRid }, select: { project: { select: { rid: true, id: true } } } });
  return t?.project ? t.project.rid ?? String(t.project.id) : null;
}

const KEY = 'project_access_v1';

/**
 * Sekali saja saat fitur ini pertama berlaku: semua anggota workspace dimasukkan ke proyek yang SUDAH ada,
 * agar tidak ada yang tiba-tiba kehilangan proyeknya. Proyek baru setelahnya hanya untuk anggota yang ditambahkan.
 */
export async function openExistingProjects(): Promise<number> {
  if (await prisma.platform_settings.findUnique({ where: { key: KEY } })) return 0;
  const [projects, members] = await Promise.all([
    prisma.projects.findMany({ where: { deleted_at: null }, select: { id: true, workspace_id: true } }),
    prisma.workspace_members.findMany({ select: { workspace_id: true, user_id: true } }),
  ]);
  const byWs = new Map<bigint, bigint[]>();
  for (const m of members) byWs.set(m.workspace_id, [...(byWs.get(m.workspace_id) ?? []), m.user_id]);
  const data = projects.flatMap((p) => (byWs.get(p.workspace_id) ?? []).map((user_id) => ({ project_id: p.id, user_id })));
  let added = 0;
  for (let i = 0; i < data.length; i += 1000) added += (await prisma.project_members.createMany({ data: data.slice(i, i + 1000), skipDuplicates: true })).count;
  await prisma.platform_settings.create({ data: { key: KEY, value: JSON.stringify({ at: new Date().toISOString(), added }) } });
  return added;
}
