import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isStr, parseId } from '../validation';
import { hasPermission } from '../services/authz';

const deny = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin mengelola template proyek.' });
const denyRead = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin melihat template proyek.' });

const MAX_TASKS = 100;
const PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);

export interface TemplateTaskShape {
  title: string;
  label: string;
  priority: string;
  startDay: number;
  endDay: number;
  subtasks: string[];
  milestone: boolean;
}

const clampInt = (v: unknown, min: number, max: number, fallback = 0): number => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Bersihkan struktur template dari klien menjadi bentuk yang aman untuk disimpan & dipakai. */
function sanitize(tasks: unknown): TemplateTaskShape[] {
  if (!Array.isArray(tasks)) return [];
  return tasks.slice(0, MAX_TASKS).map((raw) => {
    const t = (raw ?? {}) as Record<string, unknown>;
    const title = isStr(t.title) ? t.title.trim().slice(0, 200) : '';
    const label = isStr(t.label) ? t.label.trim().slice(0, 80) : 'Manajemen';
    const priority = isStr(t.priority) && PRIORITIES.has(t.priority) ? t.priority : 'medium';
    const startDay = clampInt(t.startDay, 0, 3650);
    const endDay = clampInt(t.endDay, startDay, 3650, startDay);
    const subtasks = Array.isArray(t.subtasks)
      ? t.subtasks.filter(isStr).map((s) => s.trim().slice(0, 200)).filter(Boolean).slice(0, 50)
      : [];
    return { title, label, priority, startDay, endDay, subtasks, milestone: t.milestone === true };
  }).filter((t) => t.title.length > 0);
}

const parseStructure = (raw: string): TemplateTaskShape[] => {
  try {
    const parsed = JSON.parse(raw);
    return sanitize(Array.isArray(parsed) ? parsed : parsed?.tasks);
  } catch {
    return [];
  }
};

const shape = (r: any) => ({
  id: String(r.id),
  name: r.name,
  tasks: parseStructure(r.structure_json),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function list(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(400).json({ message: 'Workspace tidak ditemukan.' }); return; }
  if (!hasPermission(req.user, 'template.view')) return void denyRead(res);
  const rows = await prisma.project_templates.findMany({ where: { workspace_id: wsId }, orderBy: { name: 'asc' } });
  res.json({ templates: rows.map(shape) });
}

export async function create(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'template.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const name = isStr(req.body?.name) ? req.body.name.trim().slice(0, 150) : '';
  if (!name) { res.status(422).json({ message: 'Nama template wajib diisi (maksimal 150 karakter).' }); return; }
  const tasks = sanitize(req.body?.tasks);
  if (!tasks.length) { res.status(422).json({ message: 'Template minimal punya satu tugas.' }); return; }

  const row = await prisma.project_templates.create({
    data: { workspace_id: wsId, name, structure_json: JSON.stringify(tasks), created_by: req.user!.id },
  });
  res.status(201).json({ template: shape(row) });
}

export async function update(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'template.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Template tidak ditemukan.' }); return; }
  const row = await prisma.project_templates.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Template tidak ditemukan.' }); return; }

  const data: any = {};
  if (req.body?.name !== undefined) {
    const name = isStr(req.body.name) ? req.body.name.trim().slice(0, 150) : '';
    if (!name) { res.status(422).json({ message: 'Nama template wajib diisi.' }); return; }
    data.name = name;
  }
  if (req.body?.tasks !== undefined) {
    const tasks = sanitize(req.body.tasks);
    if (!tasks.length) { res.status(422).json({ message: 'Template minimal punya satu tugas.' }); return; }
    data.structure_json = JSON.stringify(tasks);
  }
  const updated = await prisma.project_templates.update({ where: { id: row.id }, data });
  res.json({ template: shape(updated) });
}

export async function remove(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'template.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Template tidak ditemukan.' }); return; }
  const row = await prisma.project_templates.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Template tidak ditemukan.' }); return; }
  await prisma.project_templates.delete({ where: { id: row.id } });
  res.json({ ok: true });
}
