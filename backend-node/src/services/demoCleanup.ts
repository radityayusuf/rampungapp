import { prisma } from '../db';

/** Data contoh lama "Studio Nusa" - id dan sidik kolom. */
export const DEMO: [string, string, string, string][] = [
  ['members', 'usr-dimas', 'name', 'Dimas Aditya'],
  ['members', 'usr-bayu', 'name', 'Bayu Wicaksono'],
  ['members', 'usr-nadia', 'name', 'Nadia Putri'],
  ['spaces', 'sp-web', 'name', 'Website Klien'],
  ['projects', 'p-sinar', 'name', 'Peluncuran Website PT Sinar Jaya'],
  ['tasks', 't-riset', 'title', 'Riset referensi desain kompetitor'],
  ['clients', 'cl-sinar', 'company', 'PT Sinar Jaya'],
];

export interface DemoCleanupReport {
  total: number;
  workspaces: { id: number; name: string; count: number; byCollection: Record<string, number> }[];
  applied: boolean;
}

const TABLES: Record<string, any> = {
  members: { table: prisma.member_snapshots, field: 'name', ws: 'workspace_id' },
  spaces: { table: prisma.spaces, field: 'name', ws: 'workspace_id' },
  projects: { table: prisma.projects, field: 'name', ws: 'workspace_id' },
  tasks: { table: prisma.tasks, field: 'title', ws: 'workspace_id' },
  comments: { table: prisma.task_comments, field: 'body', ws: 'workspace_id' },
  notifications: { table: prisma.notifications, field: 'message', ws: 'workspace_id' },
  timeEntries: { table: prisma.time_entries, field: 'task_title_snapshot', ws: 'workspace_id' },
  clients: { table: prisma.clients, field: 'company_name', ws: 'workspace_id' },
  deals: { table: prisma.deals, field: 'title', ws: 'workspace_id' },
  invoices: { table: prisma.invoices, field: 'number', ws: 'workspace_id' },
  expenses: { table: prisma.expenses, field: 'note', ws: 'workspace_id' },
  attendances: { table: prisma.attendances, field: 'check_in', ws: 'workspace_id' },
  leaves: { table: prisma.leave_requests, field: 'reason', ws: 'workspace_id' },
  automations: { table: prisma.automation_rules, field: 'name', ws: 'workspace_id' },
};

export async function cleanDemoData(opts: { apply: boolean; workspaceIds?: bigint[] }): Promise<DemoCleanupReport> {
  const victims: { id: bigint; ws: bigint; collection: string }[] = [];
  for (const [collection, rid, field, val] of DEMO) {
    const meta = TABLES[collection];
    if (!meta) continue;
    const where: any = { rid };
    if (opts.workspaceIds?.length) where.workspace_id = { in: opts.workspaceIds };
    const rows = await meta.table.findMany({ where, select: { id: true, workspace_id: true, [meta.field]: true } });
    for (const r of rows) {
      const v = (r as any)[meta.field];
      if (typeof v === 'string' && v.startsWith(val)) victims.push({ id: r.id, ws: r.workspace_id, collection });
    }
  }

  const touched = [...new Set(victims.map((v) => v.ws))];
  const names = new Map((await prisma.workspaces.findMany({ where: { id: { in: touched } }, select: { id: true, name: true } })).map((w) => [w.id, w.name]));
  const report: DemoCleanupReport = {
    total: victims.length,
    applied: false,
    workspaces: touched.map((ws) => {
      const list = victims.filter((v) => v.ws === ws);
      const counts: Record<string, number> = {};
      for (const v of list) counts[v.collection] = (counts[v.collection] ?? 0) + 1;
      return { id: Number(ws), name: names.get(ws) ?? '', count: list.length, byCollection: counts };
    }),
  };

  if (opts.apply && victims.length) {
    const txTable: Record<string, string> = {
      members: 'member_snapshots', spaces: 'spaces', projects: 'projects', tasks: 'tasks',
      comments: 'task_comments', notifications: 'notifications', timeEntries: 'time_entries',
      clients: 'clients', deals: 'deals', invoices: 'invoices', expenses: 'expenses',
      attendances: 'attendances', leaves: 'leave_requests', automations: 'automation_rules',
    };
    await prisma.$transaction(async (tx) => {
      const grouped = new Map<string, bigint[]>();
      for (const v of victims) grouped.set(v.collection, [...(grouped.get(v.collection) ?? []), v.id]);
      for (const [c, ids] of grouped) {
        const t = txTable[c];
        if (t) await (tx as any)[t].deleteMany({ where: { id: { in: ids } } });
      }
      for (const ws of touched) await tx.workspaces.update({ where: { id: ws }, data: { rev: { increment: 1 } } });
    });
    report.applied = true;
  }
  return report;
}