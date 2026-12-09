import { Request, Response } from 'express';
import { prisma } from '../db';
import { atLeast } from '../services/plans';
import { planOf } from '../services/workspacePlan';

export async function show(req: Request, res: Response): Promise<void> {
  const token = String(req.params.token || '');
  if (!token || !/^[A-Za-z0-9]{16,64}$/.test(token)) {
    res.status(404).json({ message: 'Portal tidak ditemukan.' });
    return;
  }

  const project = await prisma.projects.findFirst({
    where: { portal_token: token, client_portal_enabled: true },
    select: {
      id: true, workspace_id: true, name: true, description: true,
      start_date: true, due_date: true, client_id: true,
    },
  });

  if (!project || !atLeast((await planOf(project.workspace_id)).plan, 'bisnis')) {
    res.status(404).json({ message: 'Portal tidak ditemukan atau sudah dinonaktifkan.' });
    return;
  }

  const [ws, members, client, tasks, subtasks] = await Promise.all([
    prisma.workspaces.findUnique({ where: { id: project.workspace_id }, select: { name: true } }),
    prisma.workspace_members.findMany({
      where: { workspace_id: project.workspace_id },
      select: { user_id: true, user: { select: { name: true } } },
    }),
    project.client_id
      ? prisma.clients.findFirst({ where: { workspace_id: project.workspace_id, rid: project.client_id }, select: { company_name: true } })
      : Promise.resolve(null),
    prisma.tasks.findMany({
      where: { project_id: project.id, parent_task_id: null, deleted_at: null },
      select: { id: true, title: true, status: true, due_date: true, assignee_id: true },
      orderBy: { id: 'asc' },
    }),
    prisma.tasks.findMany({
      where: { project_id: project.id, parent_task_id: { not: null }, deleted_at: null },
      select: { parent_task_id: true, status: true },
    }),
  ]);

  const names = new Map(members.map((m) => [`u${m.user_id}`, m.user.name]));
  const subByParent = new Map<string, { total: number; done: number }>();
  for (const s of subtasks) {
    const k = String(s.parent_task_id);
    const cur = subByParent.get(k) ?? { total: 0, done: 0 };
    cur.total += 1;
    if (s.status === 'done') cur.done += 1;
    subByParent.set(k, cur);
  }

  res.json({
    workspace: ws?.name || 'Workspace',
    client: client?.company_name ?? null,
    project: {
      name: project.name,
      description: project.description || '',
      startDate: project.start_date || null,
      dueDate: project.due_date || null,
    },
    tasks: tasks.map((t) => {
      const st = subByParent.get(String(t.id)) ?? { total: 0, done: 0 };
      return {
        title: t.title,
        status: t.status,
        dueDate: t.due_date,
        assignee: t.assignee_id ? names.get(`u${t.assignee_id}`) ?? null : null,
        subtasks: st.total,
        subtasksDone: st.done,
      };
    }),
  });
}