import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isStr, parseId } from '../validation';
import { hasPermission } from '../services/authz';

/** Tipe tampilan di UI ↔ enum DB (kalender/tabel memakai nama Indonesia di UI). */
const UI_TO_DB = { kanban: 'kanban', list: 'list', kalender: 'calendar', timeline: 'timeline', tabel: 'table', docs: 'docs', backlog: 'backlog' } as const;
const DB_TO_UI: Record<string, keyof typeof UI_TO_DB> = { kanban: 'kanban', list: 'list', calendar: 'kalender', timeline: 'timeline', table: 'tabel', docs: 'docs', backlog: 'backlog' };

type DbViewType = (typeof UI_TO_DB)[keyof typeof UI_TO_DB];
const dbTypeOf = (v: unknown): DbViewType | null => {
  if (!isStr(v)) return null;
  return (UI_TO_DB as Record<string, DbViewType>)[v] ?? null;
};

const shape = (r: any) => ({
  id: String(r.id),
  type: DB_TO_UI[r.type] ?? r.type,
  config: (() => { try { return r.config_json ? JSON.parse(r.config_json) : null; } catch { return null; } })(),
  position: r.position,
  updatedAt: r.updated_at,
});

async function projectOf(req: AuthRequest) {
  const wsId = req.user?.workspace_id;
  const raw = String(req.params.id ?? '');
  if (!wsId || !raw) return null;
  const include = { select: { id: true, owner_id: true } } as const;
  const id = parseId(raw);
  const project = id
    ? await prisma.projects.findFirst({ where: { id, workspace_id: wsId }, ...include })
    : await prisma.projects.findFirst({ where: { rid: raw.slice(0, 100), workspace_id: wsId }, ...include });
  if (!project) return null;
  if ((hasPermission(req.user, 'proyek.scope_assigned') || req.user?.project_scoped === true) && req.user?.role !== 'owner' && project.owner_id !== req.user?.id) {
    const pm = await prisma.project_members.findUnique({
      where: { project_id_user_id: { project_id: project.id, user_id: req.user!.id } },
      select: { id: true },
    });
    if (!pm) return null;
  }
  return project;
}

const denyView = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin melihat proyek.' });

/** Daftar tampilan tersimpan per proyek, tampilan yang terakhir dipakai paling dulu. */
export async function list(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'proyek.view')) return void denyView(res);
  const project = await projectOf(req);
  if (!project) { res.status(404).json({ message: 'Proyek tidak ditemukan.' }); return; }
  const rows = await prisma.project_views.findMany({ where: { project_id: project.id }, orderBy: { updated_at: 'desc' } });
  res.json({ views: rows.map(shape) });
}

/** Ingat tampilan (dan konfigurasi filternya) sebagai tampilan terakhir proyek. */
export async function remember(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'proyek.view')) return void denyView(res);
  const project = await projectOf(req);
  if (!project) { res.status(404).json({ message: 'Proyek tidak ditemukan.' }); return; }
  const type = dbTypeOf(req.body?.type);
  if (!type) { res.status(422).json({ message: 'Tipe tampilan tidak valid.' }); return; }

  let configJson: string | null = null;
  if (req.body?.config !== undefined && req.body.config !== null) {
    if (typeof req.body.config !== 'object' || Array.isArray(req.body.config)) {
      res.status(422).json({ message: 'Konfigurasi tampilan tidak valid.' });
      return;
    }
    const raw = JSON.stringify(req.body.config);
    if (raw.length > 5000) { res.status(422).json({ message: 'Konfigurasi tampilan terlalu besar.' }); return; }
    configJson = raw;
  }

  const existing = await prisma.project_views.findFirst({ where: { project_id: project.id, type } });
  const row = existing
    ? await prisma.project_views.update({ where: { id: existing.id }, data: { config_json: configJson, position: 0 } })
    : await prisma.project_views.create({ data: { project_id: project.id, type, config_json: configJson, position: 0 } });
  res.status(existing ? 200 : 201).json({ view: shape(row) });
}

export async function remove(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'proyek.view')) return void denyView(res);
  const project = await projectOf(req);
  if (!project) { res.status(404).json({ message: 'Proyek tidak ditemukan.' }); return; }
  const id = parseId(req.params.viewId);
  if (!id) { res.status(404).json({ message: 'Tampilan tidak ditemukan.' }); return; }
  const row = await prisma.project_views.findFirst({ where: { id, project_id: project.id } });
  if (!row) { res.status(404).json({ message: 'Tampilan tidak ditemukan.' }); return; }
  await prisma.project_views.delete({ where: { id: row.id } });
  res.json({ ok: true });
}
