import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { broadcastSync } from '../socket';
import { avatarPattern } from './avatar';
import { LIMITS, PLAN_LABEL } from '../services/plans';
import { activeProjectCount, isActiveProject, planOf, stampWorkspaceRecord } from '../services/workspacePlan';
import { applyChange, domainCount, loadCollections, readRecord } from '../store/translate';
import { allowedProjects, canOpenProject, filterCollections, projectOfTask } from '../services/projectAccess';

export const COLLECTIONS = [
  'workspace', 'members', 'spaces', 'projects', 'tasks', 'comments', 'activities', 'notifications',
  'timeEntries', 'clients', 'deals', 'invoices', 'expenses', 'attendances', 'leaves', 'automations',
] as const;

export type CollectionName = typeof COLLECTIONS[number];

const ADMIN_ONLY: string[] = ['workspace', 'automations', 'invoices', 'expenses'];
const OWN_ONLY: string[] = ['timeEntries', 'attendances', 'comments', 'leaves'];
const NO_DELETE: Record<string, { required: string; label: string }> = {
  projects: { required: 'name', label: 'proyek' },
  spaces: { required: 'name', label: 'space' },
  clients: { required: 'company', label: 'klien' },
  deals: { required: 'clientId', label: 'deal' },
};
const FINANCE_ONLY: string[] = ['invoices', 'expenses'];
const PROJECT_FINANCE = ['budget', 'spent'];
const PROJECT_PORTAL = ['clientPortalEnabled', 'portalToken'];
const LEAVE_PRIVATE = ['type', 'reason'];

const isManager = (user: any): boolean => user.role === 'owner' || user.role === 'admin' || user.role === 'superadmin';
const filled = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const omit = (o: any, keys: string[]) => {
  const copy = { ...o };
  for (const k of keys) delete copy[k];
  return copy;
};

async function existingRecord(workspaceId: bigint, collection: string, rid: string): Promise<any | null> {
  return readRecord(workspaceId, collection, rid);
}

/** Foto profil hanya boleh menunjuk berkas milik anggota itu sendiri (bukan gambar luar/pelacak). */
function badAvatar(changes: any[]): string | null {
  for (const ch of changes) {
    const url = ch.c === 'members' ? ch.data?.avatarUrl : undefined;
    if (url !== undefined && url !== null && !(typeof url === 'string' && /^u\d+$/.test(ch.id) && avatarPattern(ch.id.slice(1)).test(url))) {
      return 'Foto profil tidak valid.';
    }
  }
  return null;
}

/** Bentuk catatan yang boleh dilihat pengguna ini; null bila tidak boleh melihatnya sama sekali. */
function visible(user: any, collection: string, data: any): any | null {
  if (isManager(user)) return data;
  if (FINANCE_ONLY.includes(collection)) return null;
  if (collection === 'projects') return omit(data, PROJECT_FINANCE);
  if (collection === 'leaves' && data.userId !== `u${user.id}`) {
    return data.status === 'approved' ? omit(data, LEAVE_PRIVATE) : null;
  }
  return data;
}

async function denied(user: any, changes: any[]): Promise<string | null> {
  if (isManager(user)) return null;

  const wsId = BigInt(user.workspace_id);
  const me = `u${user.id}`;
  // Proyek yang boleh dibuka; proyek baru yang dibuat dalam kiriman yang sama ikut dihitung.
  const allowed = (await allowedProjects(user, wsId))!;
  const noAccess = 'Anda bukan anggota proyek ini. Minta pemilik, admin, atau pembuat proyek menambahkan Anda.';
  for (const ch of changes) {
    if (ch.c === 'projects' && ch.data && !(await existingRecord(wsId, 'projects', ch.id))) allowed.add(String(ch.id).trim().toLowerCase());
  }
  const openTask = async (taskRid: unknown) => {
    const inPush = changes.find((x) => x.c === 'tasks' && x.id === taskRid && x.data);
    return canOpenProject(allowed, inPush ? inPush.data.projectId : await projectOfTask(wsId, taskRid));
  };

  for (const ch of changes) {
    const c = ch.c;
    const data = ch.data ?? null;
    if (ADMIN_ONLY.includes(c)) return 'Hanya pemilik atau admin yang boleh mengubah data ini.';
    if (c === 'members' && (ch.id !== me || data === null)) return 'Anggota hanya boleh mengubah profilnya sendiri.';
    if (data !== null && data.id !== ch.id) return 'Data tidak valid: id tidak cocok.';
    const old = await existingRecord(wsId, c, ch.id);
    if (old && old.rid !== ch.id) return 'Data tidak valid: id sudah dipakai.';

    if (OWN_ONLY.includes(c)) {
      if ((old && old.data.userId !== me) || (data !== null && data.userId !== me)) {
        return 'Anggota hanya boleh mengubah catatan miliknya sendiri.';
      }
      if (c === 'leaves' && data !== null && (data.status || 'pending') !== 'pending') {
        return 'Persetujuan cuti hanya bisa dilakukan pemilik atau admin.';
      }
      if (c === 'leaves' && old && (old.data.status || 'pending') !== 'pending') {
        return 'Cuti yang sudah diputuskan hanya bisa dibatalkan pemilik atau admin.';
      }
    }

    const rule = NO_DELETE[c];
    if (rule) {
      if (data === null) return `Hanya pemilik atau admin yang boleh menghapus ${rule.label}.`;
      if (!filled(data[rule.required])) return `Data ${rule.label} tidak lengkap.`;
    }
    if (c === 'projects' && old && !canOpenProject(allowed, old.rid)) return noAccess;
    if (c === 'projects' && old && data.status !== old.data.status) {
      return 'Hanya pemilik atau admin yang boleh mengubah status proyek.';
    }
    if (c === 'tasks' && ((old && !canOpenProject(allowed, old.data.projectId)) || (data && !canOpenProject(allowed, data.projectId)))) return noAccess;
    if (c === 'comments' && ((old?.data.taskId && !(await openTask(old.data.taskId))) || (data?.taskId && !(await openTask(data.taskId))))) return noAccess;
    if ((c === 'timeEntries' || c === 'activities') && data && ((data.projectId && !canOpenProject(allowed, data.projectId)) || (data.taskId && !(await openTask(data.taskId))))) return noAccess;
    if (c === 'notifications' && data?.taskId && !(await openTask(data.taskId))) return noAccess;

    if (c === 'tasks') {
      if (data === null) {
        if (old && old.data.createdBy !== me) return 'Anggota hanya boleh menghapus tugas buatannya sendiri.';
        continue;
      }
      if (!filled(data.title)) return 'Data tugas tidak lengkap.';
      if (data.createdBy !== (old ? old.data.createdBy : me)) {
        return old ? 'Pembuat tugas tidak bisa diubah.' : 'Tugas ini sudah dihapus atau pembuatnya tidak sesuai.';
      }
      if (old && data.projectId !== undefined && data.projectId !== old.data.projectId) {
        const inPush = changes.some((x) => x.c === 'projects' && x.id === data.projectId && x.data);
        if (filled(old.data.projectId) && (!filled(data.projectId) || (!inPush && (await existingRecord(wsId, 'projects', data.projectId))?.rid !== data.projectId))) {
          return 'Proyek tujuan tugas tidak ditemukan.';
        }
      }
    }
  }
  return null;
}

async function restoreProtected(user: any, changes: any[]): Promise<void> {
  const wsId = BigInt(user.workspace_id);
  const manager = isManager(user);
  for (const ch of changes) {
    if (!ch.data) continue;
    if (ch.c === 'members' && !manager) ch.data = { ...ch.data, role: user.role };
    if (ch.c === 'projects') {
      const me = `u${user.id}`;
      const old = await existingRecord(wsId, 'projects', ch.id);
      if (!old) {
        const ids = Array.isArray(ch.data.memberIds) ? ch.data.memberIds : [];
        if (!ids.includes(me)) ch.data = { ...ch.data, memberIds: [me, ...ids] };
      } else if (!manager && old.data.ownerId !== me) {
        ch.data = { ...ch.data, memberIds: old.data.memberIds ?? [] };
      }
    }

    const hidden = ch.c === 'projects' ? PROJECT_FINANCE : ch.c === 'leaves' ? LEAVE_PRIVATE : null;
    if (!hidden) continue;
    const missing = hidden.filter((k) => ch.data[k] === undefined);
    const locked = !manager && ch.c === 'projects';
    if (!locked && !missing.length) continue;

    const old = await existingRecord(wsId, ch.c, ch.id);
    if (!old) {
      if (locked) ch.data = { ...omit(ch.data, PROJECT_PORTAL), clientPortalEnabled: false };
      continue;
    }
    const next = { ...ch.data };
    for (const k of locked ? [...PROJECT_FINANCE, ...PROJECT_PORTAL] : missing) {
      if (old.data[k] === undefined) delete next[k];
      else next[k] = old.data[k];
    }
    ch.data = next;
  }
}

export async function pull(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }

  const [ws, loaded, count, p] = await Promise.all([
    prisma.workspaces.findUnique({ where: { id: BigInt(wsId) }, select: { rev: true } }),
    loadCollections(BigInt(wsId)),
    domainCount(BigInt(wsId)),
    planOf(BigInt(wsId)),
  ]);

  const out = loaded.collections;
  out.workspace = out.workspace.map((w) => stampWorkspaceRecord(w, p));

  // Kolom keuangan tidak pernah dikirim ke anggota biasa.
  if (!isManager(req.user)) {
    for (const c of FINANCE_ONLY) out[c] = [];
    out.projects = out.projects.map((d) => visible(req.user, 'projects', d));
    out.leaves = out.leaves.map((d) => visible(req.user, 'leaves', d)).filter(Boolean);
    // Anggota biasa hanya menerima proyek yang diikutinya, beserta tugas, komentar, dan riwayatnya.
    filterCollections(out, await allowedProjects(req.user!, BigInt(wsId)), `u${req.user!.id}`);
  }

  res.json({
    empty: count === 0,
    rev: ws?.rev ? Number(ws.rev) : 0,
    role: req.user?.role,
    collections: out,
  });
}

export async function getRev(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  const ws = await prisma.workspaces.findUnique({ where: { id: BigInt(wsId) }, select: { rev: true } });
  res.json({ rev: ws?.rev ? Number(ws.rev) : 0 });
}

export async function push(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }

  const wsId = BigInt(user.workspace_id);
  const changes = req.body?.changes;
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > 2000) {
    res.status(422).json({ message: 'Perubahan tidak valid.' });
    return;
  }

  const known = COLLECTIONS as readonly string[];
  const valid = (ch: any) =>
    !!ch && typeof ch === 'object' && typeof ch.c === 'string' && known.includes(ch.c) &&
    typeof ch.id === 'string' && ch.id.length > 0 && ch.id.length <= 100 &&
    (ch.data === null || ch.data === undefined || (typeof ch.data === 'object' && !Array.isArray(ch.data)));
  if (changes.some((ch) => !valid(ch))) {
    res.status(422).json({ message: 'Format perubahan salah.' });
    return;
  }

  // Urutkan agar dependensi (space/client/project) dibuat sebelum entitas yang merujuknya.
  const order: Record<string, number> = {
    workspace: 0, members: 1, spaces: 2, clients: 3, projects: 4, deals: 5, tasks: 6,
    comments: 7, activities: 8, notifications: 9, timeEntries: 10, invoices: 11, expenses: 12,
    attendances: 13, leaves: 14, automations: 15,
  };
  changes.sort((a: any, b: any) => (order[a.c] ?? 99) - (order[b.c] ?? 99));

  const invalid = badAvatar(changes);
  if (invalid) { res.status(422).json({ message: invalid }); return; }

  const denial = await denied(user, changes);
  if (denial) { res.status(403).json({ message: denial }); return; }
  await restoreProtected(user, changes);

  const p = await planOf(wsId);
  for (const ch of changes) {
    if (ch.c === 'workspace' && ch.data) ch.data = stampWorkspaceRecord(ch.data, p);
  }

  const maxProjects = LIMITS[p.plan].activeProjects;
  if (maxProjects !== null && changes.some((ch) => ch.c === 'projects')) {
    const map = await activeProjectCount(wsId);
    const before = [...map.values()].filter(isActiveProject).length;
    for (const ch of changes) {
      if (ch.c !== 'projects') continue;
      if (ch.data == null) map.delete(ch.id);
      else map.set(ch.id, ch.data);
    }
    const after = [...map.values()].filter(isActiveProject).length;
    if (after > maxProjects && after > before) {
      res.status(403).json({ message: `Paket ${PLAN_LABEL[p.plan]} maksimal ${maxProjects} proyek aktif. Selesaikan proyek lain atau tingkatkan paket.` });
      return;
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const bumped = await tx.workspaces.update({ where: { id: wsId }, data: { rev: { increment: 1 } } });
    const nextRev = Number(bumped.rev);
    for (const ch of changes) {
      await applyChange(tx, wsId, user, ch.c, ch.id, ch.data ?? null);
    }
    return { prev: nextRev - 1, rev: nextRev };
  }, { timeout: 30_000 });

  broadcastSync(Number(wsId), { rev: result.rev, senderId: Number(user.id), applied: changes.length });
  res.json({ ok: true, applied: changes.length, rev: result.rev, prev: result.prev });
}
