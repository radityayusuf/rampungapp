import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { broadcastSync } from '../socket';
import { avatarPattern } from './avatar';
import { LIMITS, PLAN_LABEL } from '../services/plans';
import { activeProjectCount, isActiveProject, planOf, stampWorkspaceRecord } from '../services/workspacePlan';
import { applyChange, domainCount, loadCollections, readRecord } from '../store/translate';
import { hasPermission } from '../services/authz';
import {
  isProjectRole, normalizeProjectRole, projectAccessOf, projectActionDenied, projectVisibleTo,
  type ProjectRole,
} from '../services/projectAccess';

export const COLLECTIONS = [
  'workspace', 'members', 'spaces', 'projects', 'sprints', 'components', 'versions', 'savedFilters', 'tasks', 'comments', 'activities', 'notifications',
  'timeEntries', 'clients', 'deals', 'invoices', 'expenses', 'attendances', 'leaves', 'automations',
] as const;

export type CollectionName = typeof COLLECTIONS[number];

const ISSUE_TYPES = ['task', 'story', 'bug', 'epic'];
const SPRINT_STATUSES = ['planned', 'active', 'completed'];
const VERSION_STATUSES = ['unreleased', 'released', 'archived'];
const SWIMLANES = ['none', 'assignee', 'priority', 'epic', 'label'];
const SAVED_FILTER_VIEWS = ['board', 'list'];
const WIP_KEYS = ['todo', 'in_progress', 'review', 'done'];
const TASK_STATUSES = ['todo', 'in_progress', 'review', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const AUTOMATION_TRIGGERS = ['task_created', 'status_changed', 'due_soon', 'priority_changed', 'assignee_changed', 'comment_added', 'sprint_completed'];
const AUTOMATION_ACTIONS = ['notify_assignee', 'notify_whatsapp', 'notify_client', 'set_priority_high', 'set_priority', 'set_status'];
const STATUS_LABEL: Record<string, string> = { todo: 'Ide', in_progress: 'Dikerjakan', review: 'Review', done: 'Rampung' };

const filled = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const bool = (v: unknown): boolean => v === true;
const plainObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const numericId = (v: unknown): bigint | null => {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number' && Number.isInteger(v)) return BigInt(v);
  if (typeof v === 'string') {
    const m = /^u(\d+)$/.exec(v.trim());
    if (m) return BigInt(m[1]);
    if (/^\d+$/.test(v.trim())) return BigInt(v.trim());
  }
  return null;
};
const omit = (o: any, keys: string[]) => {
  const copy = { ...o };
  for (const k of keys) delete copy[k];
  return copy;
};

async function existingRecord(workspaceId: bigint, collection: string, rid: string): Promise<any | null> {
  return readRecord(workspaceId, collection, rid);
}

/** Data efektif sebuah record setelah menggabungkan perubahan yang sedang dikirim (belum diterapkan). */
async function pendingRecord(wsId: bigint, changes: any[], collection: string, rid: string): Promise<any | null> {
  const last = [...changes].reverse().find((x) => x && x.c === collection && x.id === rid);
  if (last) {
    if (!last.data) return null;
    const old = await existingRecord(wsId, collection, rid);
    return { ...(old?.data ?? {}), ...last.data, id: rid };
  }
  const old = await existingRecord(wsId, collection, rid);
  return old?.data ?? null;
}
async function pendingProject(wsId: bigint, changes: any[], rid: string): Promise<any | null> {
  return pendingRecord(wsId, changes, 'projects', rid);
}

function projectFeatureError(data: any): string | null {
  if (data.enableEpics !== undefined && typeof data.enableEpics !== 'boolean') return 'Pengaturan Epic tidak valid.';
  if (data.enableSprints !== undefined && typeof data.enableSprints !== 'boolean') return 'Pengaturan Sprint tidak valid.';
  if (data.boardSwimlane !== undefined && !SWIMLANES.includes(String(data.boardSwimlane))) return 'Pilihan swimlane tidak valid.';
  if (data.wipLimits !== undefined) {
    if (!plainObj(data.wipLimits)) return 'Batas WIP tidak valid.';
    for (const [k, v] of Object.entries(data.wipLimits)) {
      if (!WIP_KEYS.includes(k)) return 'Status batas WIP tidak valid.';
      if (v === null || v === undefined || v === '') continue;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 999) return 'Batas WIP tidak valid.';
    }
  }
  return null;
}

/** Tolak perpindahan/penambahan tugas bila batas WIP status tujuan terlampaui (menghitung semua perubahan dalam push ini). */
async function wipDenied(wsId: bigint, changes: any[], projectRid: string, targetStatus: string): Promise<string | null> {
  const project = await pendingProject(wsId, changes, projectRid);
  if (!project) return null;
  const limits = plainObj(project.wipLimits) ? project.wipLimits : {};
  const limit = Number(limits[targetStatus]);
  if (!Number.isInteger(limit) || limit <= 0) return null;

  const rows = await prisma.tasks.findMany({
    where: { workspace_id: wsId, parent_task_id: null, deleted_at: null },
    select: { rid: true, status: true, project: { select: { rid: true } } },
  });
  const state = new Map<string, { status: string; projectId: string }>();
  for (const r of rows) if (r.rid) state.set(r.rid, { status: r.status, projectId: r.project?.rid ?? '' });
  for (const ch of changes) {
    if (ch.c !== 'tasks') continue;
    if (!ch.data) { state.delete(ch.id); continue; }
    const prev = state.get(ch.id);
    state.set(ch.id, {
      status: ch.data.status !== undefined ? String(ch.data.status) : prev?.status ?? 'todo',
      projectId: ch.data.projectId !== undefined ? String(ch.data.projectId ?? '') : prev?.projectId ?? '',
    });
  }
  let count = 0;
  for (const st of state.values()) if (st.projectId === projectRid && st.status === targetStatus) count++;
  if (count > limit) return `Batas WIP status ${STATUS_LABEL[targetStatus] ?? targetStatus} (${limit}) tercapai.`;
  return null;
}

async function privateFilterDenied(wsId: bigint, user: NonNullable<AuthRequest['user']>, filter: any, projectRid: string): Promise<string | null> {
  if (filter.isShared) return null;
  if (String(filter.createdBy ?? '') === `u${user.id}`) return null;
  const access = await projectAccessOf(user, wsId, projectRid);
  if (access.role === null || access.role === 'manager') return null;
  return 'Filter pribadi hanya dapat diakses pembuat atau Manajer proyek.';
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

/* ─── Visibilitas baca (pull) berbasis izin ─── */

function applyVisibility(wsId: bigint, user: AuthRequest['user'], out: Record<string, any[]>): void {
  const me = `u${user!.id}`;
  const can = (code: string) => hasPermission(user, code);

  // Workspace: profil perusahaan hanya dengan pengaturan.view; tarif hanya dengan waktu.manage_rates.
  for (const ws of out.workspace ?? []) {
    if (!can('pengaturan.view')) delete ws.company;
    if (!can('waktu.manage_rates')) delete ws.hourlyRate;
  }

  // Daftar anggota selalu dikirim untuk nama/avatar, tetapi kontak hanya dengan anggota.view.
  if (!can('anggota.view')) {
    out.members = (out.members ?? []).map((m) => omit(m, ['email', 'phone']));
  }

  const projectVisible = can('proyek.view');
  if (!projectVisible) {
    for (const c of ['spaces', 'projects', 'sprints', 'components', 'versions', 'savedFilters', 'tasks', 'comments', 'activities']) out[c] = [];
  } else {
    // Peran proyek efektif untuk pengguna ini (dipakai UI untuk mode baca-saja & pengaturan anggota).
    const isWorkspaceOwner = user!.role === 'owner';
    const roleInProject = (p: any): ProjectRole | null => {
      if (isWorkspaceOwner || (p.ownerId && p.ownerId === me)) return 'manager';
      const mine = Array.isArray(p.members) ? p.members.find((m: any) => m && m.userId === me) : null;
      return mine ? normalizeProjectRole(mine.role) : null;
    };
    const roleByProject = new Map<string, ProjectRole | null>();
    out.projects = (out.projects ?? []).map((p) => {
      const role = roleInProject(p);
      roleByProject.set(String(p.id), role);
      return { ...p, myRole: role };
    });

    // Filter pribadi hanya terlihat oleh pembuatnya atau Manajer (termasuk yang tidak dibatasi peran proyek).
    out.savedFilters = (out.savedFilters ?? []).filter((f) => {
      if (f.isShared) return true;
      if (String(f.createdBy ?? '') === me) return true;
      const role = roleByProject.get(String(f.projectId));
      return role === null || role === 'manager';
    });

    // Batas lingkup proyek: hanya proyek tempat pengguna menjadi anggota proyek (pemilik/pembuat selalu boleh).
    if ((can('proyek.scope_assigned') || user!.project_scoped === true) && user!.role !== 'owner') {
      const allowed = new Set<string>(
        (out.projects ?? [])
          .filter((p) => p.myRole !== null)
          .map((p) => String(p.id)),
      );
      out.projects = (out.projects ?? []).filter((p) => allowed.has(String(p.id)));
      out.sprints = (out.sprints ?? []).filter((s) => allowed.has(String(s.projectId)));
      out.components = (out.components ?? []).filter((c) => allowed.has(String(c.projectId)));
      out.versions = (out.versions ?? []).filter((v) => allowed.has(String(v.projectId)));
      out.savedFilters = (out.savedFilters ?? []).filter((f) => allowed.has(String(f.projectId)));
      out.tasks = (out.tasks ?? []).filter((t) => !t.projectId || allowed.has(String(t.projectId)));
      const taskIds = new Set<string>((out.tasks ?? []).map((t) => String(t.id)));
      out.comments = (out.comments ?? []).filter((c) => taskIds.has(String(c.taskId)));
      out.activities = (out.activities ?? []).filter((a) =>
        a.projectId ? allowed.has(String(a.projectId)) : a.taskId ? taskIds.has(String(a.taskId)) : true,
      );
      const usedSpaces = new Set<string>((out.projects ?? []).map((p) => String(p.spaceId ?? '')));
      out.spaces = (out.spaces ?? []).filter((s) => usedSpaces.has(String(s.id)));
      out.notifications = (out.notifications ?? []).filter((n) => !n.taskId || taskIds.has(String(n.taskId)));
    }
    if (!can('keuangan.view')) {
      out.projects = (out.projects ?? []).map((p) => omit(p, ['budget', 'spent']));
    }
    if (!can('proyek.portal_manage')) {
      out.projects = (out.projects ?? []).map((p) => omit(p, ['portalToken', 'clientPortalEnabled']));
    }
    if (!can('proyek.manage') && !can('proyek.manage_members')) {
      out.projects = (out.projects ?? []).map((p) => omit(p, ['memberIds']));
    }
  }

  // Notifikasi: selalu hanya milik pengguna sendiri.
  out.notifications = (out.notifications ?? []).filter((n) => n.userId === me);

  // Time tracking.
  if (!can('waktu.view')) {
    out.timeEntries = [];
  } else if (!can('waktu.view_all')) {
    out.timeEntries = (out.timeEntries ?? []).filter((t) => t.userId === me);
  }

  // SDM: cuti & absensi.
  if (!can('sdm.view')) {
    out.leaves = [];
    out.attendances = [];
  } else if (!can('sdm.manage') && !can('cuti.approve')) {
    out.leaves = (out.leaves ?? []).filter((l) => l.userId === me);
    out.attendances = (out.attendances ?? []).filter((a) => a.userId === me);
  }

  if (!can('crm.view')) {
    out.clients = [];
    out.deals = [];
  }
  if (!can('keuangan.view')) {
    out.invoices = [];
    out.expenses = [];
  }
  if (!can('otomasi.view')) {
    out.automations = [];
  }
}

/* ─── Pemeriksaan tulis (push) berbasis izin ─── */

async function memberOfWorkspace(wsId: bigint, userId: bigint): Promise<boolean> {
  const m = await prisma.workspace_members.findUnique({
    where: { workspace_id_user_id: { workspace_id: wsId, user_id: userId } },
    select: { id: true },
  });
  return !!m;
}

/** Apakah pengguna boleh mengakses proyek ini bila perannya dibatasi ke proyek yang ditugaskan. */
async function canAccessProject(wsId: bigint, user: NonNullable<AuthRequest['user']>, projectRid: string): Promise<boolean> {
  const access = await projectAccessOf(user, wsId, projectRid);
  return projectVisibleTo(access, user);
}

/** Gabungan cek visibilitas (scope_assigned) + peran proyek (viewer/member/manager). */
async function projectGuard(
  wsId: bigint,
  user: NonNullable<AuthRequest['user']>,
  projectRid: string,
  need: 'work' | 'manage',
  notFound = 'Proyek tidak ditemukan.',
): Promise<string | null> {
  const access = await projectAccessOf(user, wsId, projectRid);
  if (!projectVisibleTo(access, user)) return notFound;
  return projectActionDenied(access, need);
}

async function taskProjectRid(taskRid: string): Promise<string | null> {
  const t = await prisma.tasks.findFirst({ where: { rid: taskRid }, select: { project: { select: { rid: true } } } });
  return t?.project?.rid ?? null;
}

interface MemberSpec { userId: string; role: ProjectRole }

/** Parse payload `members: [{ userId, role }]`; role bawaan member. */
function parseMembersPayload(v: unknown): { list: MemberSpec[]; error?: string } {
  if (!Array.isArray(v)) return { list: [], error: 'Data anggota proyek tidak valid.' };
  const list: MemberSpec[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { list: [], error: 'Data anggota proyek tidak valid.' };
    const obj = raw as Record<string, unknown>;
    const uid = numericId(obj.userId ?? obj.id);
    if (!uid) return { list: [], error: 'Anggota proyek tidak valid.' };
    const roleRaw = obj.role === undefined || obj.role === null ? 'member' : obj.role;
    if (!isProjectRole(roleRaw)) return { list: [], error: 'Peran anggota proyek tidak valid.' };
    list.push({ userId: `u${uid}`, role: roleRaw });
  }
  return { list };
}

function memberMapOf(data: any): Map<string, ProjectRole> {
  const map = new Map<string, ProjectRole>();
  if (Array.isArray(data?.members)) {
    for (const raw of data.members) {
      if (!raw || typeof raw !== 'object') continue;
      const uid = numericId(raw.userId ?? raw.id);
      if (uid) map.set(`u${uid}`, normalizeProjectRole(raw.role));
    }
  } else if (Array.isArray(data?.memberIds)) {
    for (const id of data.memberIds) {
      const uid = numericId(id);
      if (uid) map.set(`u${uid}`, 'member');
    }
  }
  return map;
}

/** Apakah perubahan pada record proyek benar-benar mengubah keanggotaan/peran anggota proyek? */
function memberUpdateOf(oldData: any, data: any): { changed: boolean; error?: string } {
  if (data.members !== undefined) {
    const parsed = parseMembersPayload(data.members);
    if (parsed.error) return { changed: false, error: parsed.error };
    const next = new Map<string, ProjectRole>();
    for (const m of parsed.list) next.set(m.userId, m.role);
    const before = new Map<string, ProjectRole>();
    if (Array.isArray(oldData?.members)) {
      for (const raw of oldData.members) {
        if (!raw || typeof raw !== 'object') continue;
        const uid = numericId(raw.userId ?? raw.id);
        if (uid) before.set(`u${uid}`, normalizeProjectRole(raw.role));
      }
    } else if (Array.isArray(oldData?.memberIds)) {
      for (const id of oldData.memberIds) {
        const uid = numericId(id);
        if (uid) before.set(`u${uid}`, 'member');
      }
    }
    if (next.size !== before.size) return { changed: true };
    for (const [uid, role] of next) if (before.get(uid) !== role) return { changed: true };
    return { changed: false };
  }
  if (data.memberIds !== undefined) {
    if (!Array.isArray(data.memberIds)) return { changed: false, error: 'Data anggota proyek tidak valid.' };
    const next = new Set<string>();
    for (const id of data.memberIds) {
      const uid = numericId(id);
      if (uid) next.add(`u${uid}`);
    }
    const before = new Set<string>();
    for (const id of Array.isArray(oldData?.memberIds) ? oldData.memberIds : []) {
      const uid = numericId(id);
      if (uid) before.add(`u${uid}`);
    }
    if (next.size !== before.size) return { changed: true };
    for (const uid of next) if (!before.has(uid)) return { changed: true };
    return { changed: false };
  }
  return { changed: false };
}

/** Validasi format & aturan minimal satu Manajer pada payload anggota proyek (sebelum apply). */
async function validateProjectMembers(wsId: bigint, changes: any[]): Promise<string | null> {
  for (const ch of changes) {
    if (ch.c !== 'projects' || !ch.data || ch.data.members === undefined) continue;
    const parsed = parseMembersPayload(ch.data.members);
    if (parsed.error) return parsed.error;
    const old = await existingRecord(wsId, 'projects', ch.id);
    if (!old) continue;
    const update = memberUpdateOf(old.data, ch.data);
    if (!update.changed) continue;
    const hasManager = parsed.list.some((m) => m.role === 'manager');
    if (!hasManager) return 'Proyek harus memiliki minimal satu Manajer.';
  }
  return null;
}

async function denied(user: NonNullable<AuthRequest['user']>, changes: any[]): Promise<string | null> {
  const wsId = BigInt(user.workspace_id);
  const me = `u${user.id}`;
  const can = (code: string) => hasPermission(user, code);

  for (const ch of changes) {
    const c = ch.c;
    const data = ch.data ?? null;
    const remove = data === null;

    if (data !== null && data.id !== undefined && String(data.id) !== ch.id) {
      return 'Data tidak valid: id tidak cocok.';
    }

    // ── workspace ──
    if (c === 'workspace') {
      if (remove) return 'Workspace tidak dapat dihapus.';
      const oldWs = (await readRecord(wsId, 'workspace', 'ws-main'))?.data ?? {};
      const changed = Object.keys(data).filter((k) => JSON.stringify(data[k]) !== JSON.stringify((oldWs as any)[k]));
      for (const k of changed) {
        if (k === 'enabledModules') {
          if (!can('modul.manage')) return 'Anda tidak memiliki izin mengelola modul.';
        } else if (k === 'hourlyRate') {
          if (!can('waktu.manage_rates')) return 'Anda tidak memiliki izin mengatur tarif per jam.';
        } else if (!can('pengaturan.manage')) {
          return 'Anda tidak memiliki izin mengubah pengaturan workspace.';
        }
      }
      continue;
    }

    const old = await existingRecord(wsId, c, ch.id);
    if (old && old.rid !== ch.id) return 'Data tidak valid: id sudah dipakai.';

    switch (c) {
      case 'members': {
        if (remove) return 'Anggota tidak dapat dihapus dari daftar profil.';
        if (ch.id === me) continue; // profil sendiri
        // Catatan anggota lama tanpa akun (mis. "usr-dimas") hanya boleh ditulis pengelola anggota.
        if (!/^u\d+$/.test(ch.id) && can('anggota.manage')) continue;
        return 'Anggota hanya boleh mengubah profilnya sendiri.';
      }
      case 'spaces': {
        if (remove) {
          if (!can('proyek.delete')) return 'Anda tidak memiliki izin menghapus space proyek.';
          continue;
        }
        if (!can('proyek.manage')) return 'Anda tidak memiliki izin mengelola space proyek.';
        if (!filled(data.name)) return 'Data space tidak lengkap.';
        continue;
      }
      case 'projects': {
        if (remove) {
          if (!can('proyek.delete')) return 'Anda tidak memiliki izin menghapus proyek.';
          const guard = await projectGuard(wsId, user, ch.id, 'manage', 'Proyek tidak ditemukan.');
          if (guard) return guard;
          continue;
        }
        if (!can('proyek.manage')) return 'Anda tidak memiliki izin mengubah proyek.';
        const featureError = projectFeatureError(data);
        if (featureError) return featureError;
        if (!old) {
          if (!filled(data.name)) return 'Nama proyek wajib diisi.';
          continue;
        }
        const guard = await projectGuard(wsId, user, ch.id, 'manage', 'Proyek tidak ditemukan.');
        if (guard) return guard;
        if (data.name === undefined) {
          if (!can('proyek.delete')) return 'Nama proyek wajib diisi.';
        } else if (!filled(data.name)) {
          return 'Nama proyek wajib diisi.';
        }
        if (data.status === undefined) {
          if (!can('proyek.delete')) return 'Status proyek wajib diisi.';
        } else if (String(data.status) !== String(old.data.status) && !can('proyek.delete')) {
          return 'Anda tidak memiliki izin mengubah status proyek.';
        }
        const memberUpdate = memberUpdateOf(old.data, data);
        if (!memberUpdate.error && memberUpdate.changed && !can('proyek.manage_members')) {
          return 'Anda tidak memiliki izin mengatur anggota proyek.';
        }
        continue;
      }
      case 'tasks': {
        if (remove) {
          if (!old) continue;
          if (!can('proyek.manage')) return 'Anda tidak memiliki izin menghapus tugas.';
          if (!can('tugas.delete_any') && old.data.createdBy !== me) return 'Anggota hanya boleh menghapus tugas buatannya sendiri.';
          const oldPid = String(old.data.projectId ?? '');
          const guard = await projectGuard(wsId, user, oldPid, 'work', 'Tugas tidak ditemukan.');
          if (guard) return guard;
          continue;
        }
        if (!can('proyek.manage')) return 'Anda tidak memiliki izin mengubah tugas.';
        if (!filled(data.title)) return 'Data tugas tidak lengkap.';
        if (data.type !== undefined && !ISSUE_TYPES.includes(String(data.type))) return 'Jenis tugas tidak valid.';
        if (data.storyPoints !== undefined && data.storyPoints !== null && data.storyPoints !== '') {
          const sp = Number(data.storyPoints);
          if (typeof data.storyPoints !== 'number' && typeof data.storyPoints !== 'string') return 'Story point tidak valid.';
          if (!Number.isFinite(sp) || sp < 0 || sp > 9999.99) return 'Story point tidak valid.';
        }

        const oldPid = old ? String(old.data.projectId ?? '') : '';
        if (!old) {
          const cb = str(data.createdBy);
          if (cb && cb !== me) return 'Tugas baru wajib atas nama sendiri.';
          if (filled(data.projectId)) {
            const guard = await projectGuard(wsId, user, String(data.projectId), 'work', 'Proyek tidak ditemukan.');
            if (guard) return guard;
          }
        } else {
          if (data.createdBy !== undefined && data.createdBy !== old.data.createdBy) return 'Pembuat tugas tidak bisa diubah.';
          const oldGuard = await projectGuard(wsId, user, oldPid, 'work', 'Tugas tidak ditemukan.');
          if (oldGuard) return oldGuard;
          if (data.projectId !== undefined && data.projectId !== old.data.projectId) {
            if (!can('tugas.move')) return 'Anda tidak memiliki izin memindahkan tugas antarproyek.';
            const newPid = String(data.projectId ?? '');
            if (filled(oldPid)) {
              // Tugas yang sudah berada di proyek: tujuan baru wajib proyek yang ada (persis, peka huruf besar/kecil).
              if (!filled(newPid)) return 'Proyek tujuan tugas tidak ditemukan.';
              const inPush = changes.some((x) => x.c === 'projects' && x.id === newPid && x.data);
              const target = await existingRecord(wsId, 'projects', newPid);
              if (!inPush && (!target || String(target.rid) !== newPid)) return 'Proyek tujuan tugas tidak ditemukan.';
              const targetGuard = await projectGuard(wsId, user, newPid, 'work', 'Proyek tujuan tugas tidak ditemukan.');
              if (targetGuard) return targetGuard;
            } else if (filled(newPid)) {
              const target = await existingRecord(wsId, 'projects', newPid);
              if (target && String(target.rid) === newPid) {
                const targetGuard = await projectGuard(wsId, user, newPid, 'work', 'Proyek tujuan tugas tidak ditemukan.');
                if (targetGuard) return targetGuard;
              }
            }
          }
        }

        const finalPid = data.projectId !== undefined ? String(data.projectId ?? '') : oldPid;
        const projectChanged = !!old && finalPid !== oldPid;
        const project = filled(finalPid) ? await pendingProject(wsId, changes, finalPid) : null;
        const effectiveType = data.type !== undefined ? String(data.type) : old?.data.type ?? 'task';
        const oldEpic = String(old?.data.epicId ?? '');
        const effectiveEpicId = data.epicId !== undefined
          ? String(data.epicId ?? '')
          : projectChanged ? '' : oldEpic;
        const epicChanged = effectiveEpicId !== oldEpic;
        const newEpicAssignment = effectiveEpicId !== '' && (!old || projectChanged || epicChanged);

        if (newEpicAssignment && project && !project.enableEpics) return 'Fitur Epic tidak aktif di proyek ini.';
        if (effectiveType === 'epic' && (!old || old.data.type !== 'epic') && project && !project.enableEpics) {
          return 'Fitur Epic tidak aktif di proyek ini.';
        }

        if (effectiveEpicId && (newEpicAssignment || data.epicId !== undefined)) {
          if (effectiveEpicId === ch.id) return 'Tugas tidak dapat menjadi epic bagi dirinya sendiri.';
          const target = await pendingRecord(wsId, changes, 'tasks', effectiveEpicId);
          if (!target) return 'Epic tujuan tidak ditemukan.';
          if (String(target.type ?? 'task') !== 'epic') return 'Tugas tujuan harus berjenis Epic.';
          if (String(target.projectId ?? '') !== finalPid) return 'Epic harus berada di proyek yang sama.';
          // Cegah relasi epic berputar.
          const seen = new Set<string>([ch.id]);
          let cursor = effectiveEpicId;
          while (cursor) {
            if (seen.has(cursor)) return 'Relasi epic tidak boleh berputar.';
            seen.add(cursor);
            const parent = await pendingRecord(wsId, changes, 'tasks', cursor);
            cursor = parent ? String(parent.epicId ?? '') : '';
          }
        }

        if (old && old.data.type === 'epic' && effectiveType !== 'epic') {
          const dbTask = await prisma.tasks.findFirst({
            where: { workspace_id: wsId, rid: ch.id }, select: { id: true },
          });
          if (dbTask) {
            const refCount = await prisma.tasks.count({
              where: { workspace_id: wsId, epic_id: dbTask.id, deleted_at: null, parent_task_id: null },
            });
            if (refCount > 0) return 'Epic yang masih dipakai tugas lain tidak dapat diubah jenisnya.';
          }
          const pendingRef = changes.some((x) =>
            x.c === 'tasks' && x.id !== ch.id && x.data && String(x.data.epicId ?? '') === ch.id,
          );
          if (pendingRef) return 'Epic yang masih dipakai tugas lain tidak dapat diubah jenisnya.';
        }

        const oldSprint = String(old?.data.sprintId ?? '');
        const effectiveSprintId = data.sprintId !== undefined
          ? String(data.sprintId ?? '')
          : projectChanged ? '' : oldSprint;
        const newSprintAssignment = effectiveSprintId !== '' && (!old || projectChanged || effectiveSprintId !== oldSprint);
        if (effectiveSprintId && (newSprintAssignment || data.sprintId !== undefined)) {
          if (newSprintAssignment && project && !project.enableSprints) return 'Fitur Sprint tidak aktif di proyek ini.';
          const sprint = await pendingRecord(wsId, changes, 'sprints', effectiveSprintId);
          if (!sprint) return 'Sprint tidak ditemukan.';
          if (String(sprint.projectId ?? '') !== finalPid) return 'Sprint harus berada di proyek yang sama.';
          if (newSprintAssignment && String(sprint.status ?? 'planned') === 'completed') {
            return 'Tugas tidak dapat ditambahkan ke sprint yang sudah selesai.';
          }
        }

        const oldComponentId = String(old?.data.componentId ?? '');
        const effectiveComponentId = data.componentId !== undefined
          ? String(data.componentId ?? '')
          : projectChanged ? '' : oldComponentId;
        if (effectiveComponentId && (data.componentId !== undefined || projectChanged || effectiveComponentId !== oldComponentId)) {
          const component = await pendingRecord(wsId, changes, 'components', effectiveComponentId);
          if (!component) return 'Komponen tidak ditemukan.';
          if (String(component.projectId ?? '') !== finalPid) return 'Komponen harus berada di proyek yang sama.';
        }

        const oldFixVersionId = String(old?.data.fixVersionId ?? '');
        const effectiveFixVersionId = data.fixVersionId !== undefined
          ? String(data.fixVersionId ?? '')
          : projectChanged ? '' : oldFixVersionId;
        if (effectiveFixVersionId && (data.fixVersionId !== undefined || projectChanged || effectiveFixVersionId !== oldFixVersionId)) {
          const version = await pendingRecord(wsId, changes, 'versions', effectiveFixVersionId);
          if (!version) return 'Versi rilis tidak ditemukan.';
          if (String(version.projectId ?? '') !== finalPid) return 'Versi rilis harus berada di proyek yang sama.';
        }

        if (filled(finalPid)) {
          const finalStatus = data.status !== undefined ? String(data.status) : old?.data.status ?? 'todo';
          const statusChanged = !old || (data.status !== undefined && String(data.status) !== String(old.data.status));
          if (statusChanged || projectChanged) {
            const wipError = await wipDenied(wsId, changes, finalPid, finalStatus);
            if (wipError) return wipError;
          }
        }
        continue;
      }
      case 'sprints': {
        if (!can('proyek.manage')) return 'Anda tidak memiliki izin mengelola sprint.';
        if (remove) {
          if (!old) continue;
          const guard = await projectGuard(wsId, user, String(old.data.projectId ?? ''), 'manage', 'Sprint tidak ditemukan.');
          if (guard) return guard;
          continue;
        }
        const projectRid = data.projectId !== undefined ? String(data.projectId ?? '') : old ? String(old.data.projectId ?? '') : '';
        if (!filled(projectRid)) return 'Proyek sprint wajib diisi.';
        const project = await pendingProject(wsId, changes, projectRid);
        if (!project) return 'Proyek tidak ditemukan.';
        const guard = await projectGuard(wsId, user, projectRid, 'manage', 'Proyek tidak ditemukan.');
        if (guard) return guard;
        if (old && old.data.projectId && String(old.data.projectId) !== projectRid) {
          const oldGuard = await projectGuard(wsId, user, String(old.data.projectId), 'manage', 'Sprint tidak ditemukan.');
          if (oldGuard) return oldGuard;
        }
        if (!old && !filled(data.name)) return 'Nama sprint wajib diisi.';
        if (data.name !== undefined && !filled(data.name)) return 'Nama sprint wajib diisi.';
        const status = data.status !== undefined ? String(data.status) : old?.data.status ?? 'planned';
        if (!SPRINT_STATUSES.includes(status)) return 'Status sprint tidak valid.';
        const start = data.startDate !== undefined ? String(data.startDate ?? '') : String(old?.data.startDate ?? '');
        const end = data.endDate !== undefined ? String(data.endDate ?? '') : String(old?.data.endDate ?? '');
        const validIso = (s: string) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
          const d = new Date(`${s}T00:00:00Z`);
          return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
        };
        if ((start && !validIso(start)) || (end && !validIso(end))) return 'Tanggal sprint tidak valid.';
        if (start && end && start > end) return 'Tanggal mulai sprint melebihi tanggal selesai.';

        if (status === 'active') {
          const rows = await prisma.sprints.findMany({
            where: { workspace_id: wsId, deleted_at: null },
            select: { rid: true, status: true, project: { select: { rid: true } } },
          });
          const map = new Map<string, { status: string; projectId: string }>();
          for (const r of rows) if (r.rid) map.set(r.rid, { status: r.status, projectId: r.project?.rid ?? '' });
          for (const ch2 of changes) {
            if (ch2.c !== 'sprints') continue;
            if (!ch2.data) { map.delete(ch2.id); continue; }
            const prev = map.get(ch2.id);
            map.set(ch2.id, {
              status: ch2.data.status !== undefined ? String(ch2.data.status) : prev?.status ?? 'planned',
              projectId: ch2.data.projectId !== undefined ? String(ch2.data.projectId ?? '') : prev?.projectId ?? '',
            });
          }
          for (const [id, s] of map) {
            if (id !== ch.id && s.projectId === projectRid && s.status === 'active') return 'Proyek sudah memiliki sprint aktif.';
          }
        }
        continue;
      }
      case 'components': {
        if (!can('proyek.manage')) return 'Anda tidak memiliki izin mengelola komponen.';
        if (remove) {
          if (!old) continue;
          const guard = await projectGuard(wsId, user, String(old.data.projectId ?? ''), 'manage', 'Komponen tidak ditemukan.');
          if (guard) return guard;
          continue;
        }
        const projectRid = data.projectId !== undefined ? String(data.projectId ?? '') : old ? String(old.data.projectId ?? '') : '';
        if (!filled(projectRid)) return 'Proyek komponen wajib diisi.';
        const project = await pendingProject(wsId, changes, projectRid);
        if (!project) return 'Proyek tidak ditemukan.';
        const guard = await projectGuard(wsId, user, projectRid, 'manage', 'Proyek tidak ditemukan.');
        if (guard) return guard;
        if (old && old.data.projectId && String(old.data.projectId) !== projectRid) {
          const oldGuard = await projectGuard(wsId, user, String(old.data.projectId), 'manage', 'Komponen tidak ditemukan.');
          if (oldGuard) return oldGuard;
        }
        if (!old && !filled(data.name)) return 'Nama komponen wajib diisi.';
        if (data.name !== undefined && !filled(data.name)) return 'Nama komponen wajib diisi.';
        if (data.description !== undefined && data.description !== null && typeof data.description !== 'string') {
          return 'Deskripsi komponen tidak valid.';
        }
        if (data.leadId !== undefined && data.leadId !== null && data.leadId !== '') {
          const leadId = numericId(data.leadId);
          if (!leadId) return 'Penanggung jawab komponen tidak valid.';
          if (!(await memberOfWorkspace(wsId, leadId))) return 'Penanggung jawab komponen harus anggota workspace.';
        }
        continue;
      }
      case 'versions': {
        if (!can('proyek.manage')) return 'Anda tidak memiliki izin mengelola versi rilis.';
        if (remove) {
          if (!old) continue;
          const guard = await projectGuard(wsId, user, String(old.data.projectId ?? ''), 'manage', 'Versi rilis tidak ditemukan.');
          if (guard) return guard;
          continue;
        }
        const projectRid = data.projectId !== undefined ? String(data.projectId ?? '') : old ? String(old.data.projectId ?? '') : '';
        if (!filled(projectRid)) return 'Proyek versi rilis wajib diisi.';
        const project = await pendingProject(wsId, changes, projectRid);
        if (!project) return 'Proyek tidak ditemukan.';
        const guard = await projectGuard(wsId, user, projectRid, 'manage', 'Proyek tidak ditemukan.');
        if (guard) return guard;
        if (old && old.data.projectId && String(old.data.projectId) !== projectRid) {
          const oldGuard = await projectGuard(wsId, user, String(old.data.projectId), 'manage', 'Versi rilis tidak ditemukan.');
          if (oldGuard) return oldGuard;
        }
        if (!old && !filled(data.name)) return 'Nama versi rilis wajib diisi.';
        if (data.name !== undefined && !filled(data.name)) return 'Nama versi rilis wajib diisi.';
        const status = data.status !== undefined ? String(data.status) : old?.data.status ?? 'unreleased';
        if (!VERSION_STATUSES.includes(status)) return 'Status versi rilis tidak valid.';
        const start = data.startDate !== undefined ? String(data.startDate ?? '') : String(old?.data.startDate ?? '');
        const release = data.releaseDate !== undefined ? String(data.releaseDate ?? '') : String(old?.data.releaseDate ?? '');
        const validIso = (s: string) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
          const d = new Date(`${s}T00:00:00Z`);
          return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
        };
        if ((start && !validIso(start)) || (release && !validIso(release))) return 'Tanggal versi rilis tidak valid.';
        if (start && release && start > release) return 'Tanggal mulai versi melebihi tanggal rilis.';
        continue;
      }
      case 'savedFilters': {
        if (!can('proyek.manage')) return 'Anda tidak memiliki izin menyimpan filter.';
        const oldPid = old ? String(old.data.projectId ?? '') : '';
        if (remove) {
          if (!old) continue;
          const guard = await projectGuard(wsId, user, oldPid, 'work', 'Filter tidak ditemukan.');
          if (guard) return guard;
          const priv = await privateFilterDenied(wsId, user, old.data, oldPid);
          if (priv) return priv;
          continue;
        }
        const projectRid = data.projectId !== undefined ? String(data.projectId ?? '') : oldPid;
        if (!filled(projectRid)) return 'Proyek filter wajib diisi.';
        const project = await pendingProject(wsId, changes, projectRid);
        if (!project) return 'Proyek tidak ditemukan.';
        const guard = await projectGuard(wsId, user, projectRid, 'work', 'Proyek tidak ditemukan.');
        if (guard) return guard;
        if (old) {
          if (oldPid && oldPid !== projectRid) {
            const oldGuard = await projectGuard(wsId, user, oldPid, 'work', 'Filter tidak ditemukan.');
            if (oldGuard) return oldGuard;
          }
          const priv = await privateFilterDenied(wsId, user, old.data, oldPid);
          if (priv) return priv;
        }
        if (!old && !filled(data.name)) return 'Nama filter wajib diisi.';
        if (data.name !== undefined && !filled(data.name)) return 'Nama filter wajib diisi.';
        if (data.query !== undefined && !plainObj(data.query)) return 'Query filter tidak valid.';
        if (data.viewType !== undefined && !SAVED_FILTER_VIEWS.includes(String(data.viewType))) return 'Tampilan filter tidak valid.';
        if (data.swimlane !== undefined && data.swimlane !== null && data.swimlane !== '' && !SWIMLANES.includes(String(data.swimlane))) {
          return 'Pilihan swimlane filter tidak valid.';
        }
        continue;
      }
      case 'comments': {
        const oldRid = old && filled(old.data.taskId) ? await taskProjectRid(String(old.data.taskId)) : null;
        const newRid = !remove && filled(data.taskId) ? await taskProjectRid(String(data.taskId)) : oldRid;
        for (const rid of new Set([oldRid ?? '', newRid ?? ''])) {
          if (!old && !rid) continue;
          if (!(await canAccessProject(wsId, user, rid))) return 'Komentar tidak ditemukan.';
          const guard = projectActionDenied(await projectAccessOf(user, wsId, rid), 'work');
          if (guard) return guard;
        }
        if (remove) {
          if (!old) continue;
          if (old.data.userId !== me && !can('komentar.moderate')) return 'Anda hanya boleh menghapus komentar sendiri.';
          continue;
        }
        if (old) {
          if (old.data.userId !== me && !can('komentar.moderate')) return 'Anda hanya boleh mengubah komentar sendiri.';
          if (data.userId !== undefined && data.userId !== old.data.userId && !can('komentar.moderate')) return 'Penulis komentar tidak bisa diubah.';
        } else {
          if (!can('proyek.manage')) return 'Anda tidak memiliki izin menulis komentar.';
          if (data.userId !== undefined && data.userId !== me) return 'Komentar baru wajib atas nama sendiri.';
        }
        continue;
      }
      case 'activities': {
        // Izin: hanya membuat atas nama sendiri; menghapus diabaikan (frontend memangkas feed saat entitas dihapus).
        if (remove) continue;
        if (old) {
          if (old.data.userId !== me) return 'Aktivitas hanya boleh diubah oleh pencatatnya.';
        } else {
          if (data.userId !== undefined && data.userId !== me) return 'Aktivitas hanya boleh dicatat atas nama sendiri.';
        }
        const projectRids = new Set<string>();
        const addActivityProject = async (d: any) => {
          if (filled(d?.projectId)) projectRids.add(String(d.projectId));
          if (filled(d?.taskId)) {
            const pr = await taskProjectRid(String(d.taskId));
            if (pr) projectRids.add(pr);
          }
        };
        await addActivityProject(old?.data);
        await addActivityProject(data);
        for (const rid of projectRids) {
          if (!(await canAccessProject(wsId, user, rid))) return 'Proyek tidak ditemukan.';
          const guard = projectActionDenied(await projectAccessOf(user, wsId, rid), 'work');
          if (guard) return guard;
        }
        continue;
      }
      case 'notifications': {
        if (remove) {
          if (old && old.data.userId !== me) return 'Anda hanya boleh menghapus notifikasi sendiri.';
          continue;
        }
        if (old) {
          if (old.data.userId !== me) return 'Anda hanya boleh mengubah notifikasi sendiri.';
          if (data.userId !== undefined && data.userId !== old.data.userId) return 'Penerima notifikasi tidak bisa diubah.';
          continue;
        }
        const recipient = str(data.userId);
        const rid = numericId(recipient);
        if (!rid) return 'Penerima notifikasi tidak valid.';
        if (recipient !== me) {
          if (!(await memberOfWorkspace(wsId, rid))) return 'Penerima notifikasi harus anggota workspace.';
          if (data.actorId !== undefined && data.actorId !== me) return 'Aktor notifikasi harus Anda sendiri.';
        }
        continue;
      }
      case 'timeEntries': {
        const timeProjectRids = async (d: any): Promise<string[]> => {
          const rids = new Set<string>();
          if (filled(d?.projectId)) rids.add(String(d.projectId));
          if (filled(d?.taskId)) {
            const pr = await taskProjectRid(String(d.taskId));
            if (pr) rids.add(pr);
          }
          return [...rids];
        };
        const checkTimeProject = async (d: any): Promise<string | null> => {
          for (const rid of await timeProjectRids(d)) {
            if (!(await canAccessProject(wsId, user, rid))) return 'Proyek tidak ditemukan.';
            const guard = projectActionDenied(await projectAccessOf(user, wsId, rid), 'work');
            if (guard) return guard;
          }
          return null;
        };
        if (remove) {
          if (!old) continue;
          if (!can('waktu.manage')) return 'Anda tidak memiliki izin menghapus catatan waktu.';
          if (old.data.userId !== me && !can('waktu.view_all')) return 'Anda hanya boleh menghapus catatan waktu sendiri.';
          const guard = await checkTimeProject(old.data);
          if (guard) return guard;
          continue;
        }
        if (!can('waktu.manage')) return 'Anda tidak memiliki izin mencatat waktu.';
        if (!old) {
          if (!can('waktu.view_all') && data.userId !== me) return 'Anda hanya boleh mencatat waktu atas nama sendiri.';
          const guard = await checkTimeProject(data);
          if (guard) return guard;
          continue;
        }
        if (old.data.userId !== me && !can('waktu.view_all')) return 'Anda hanya boleh mengubah catatan waktu sendiri.';
        if (can('waktu.view_all')) {
          if (data.userId !== undefined && data.userId !== old.data.userId) return 'Pemilik catatan waktu tidak bisa diubah.';
        } else if (data.userId !== me) {
          return 'Anda hanya boleh mencatat waktu atas nama sendiri.';
        }
        const guardOld = await checkTimeProject(old.data);
        if (guardOld) return guardOld;
        const guardNew = await checkTimeProject(data);
        if (guardNew) return guardNew;
        continue;
      }
      case 'clients': {
        if (!can('crm.manage')) return 'Anda tidak memiliki izin mengelola data CRM.';
        if (!remove && data.company !== undefined && !filled(data.company)) return 'Data klien tidak lengkap.';
        continue;
      }
      case 'deals': {
        if (!can('crm.manage')) return 'Anda tidak memiliki izin mengelola data CRM.';
        if (!remove && data.clientId !== undefined && !filled(data.clientId)) return 'Data deal tidak lengkap.';
        continue;
      }
      case 'invoices': {
        if (!can('keuangan.manage')) return 'Anda tidak memiliki izin mengelola keuangan.';
        if (remove) continue;
        const newPaid = data.status === 'paid' || data.status === undefined && old?.data.status === 'paid';
        if (data.status === 'paid' && (!old || old.data.status !== 'paid') && !can('keuangan.mark_paid')) {
          return 'Anda tidak memiliki izin menandai invoice lunas.';
        }
        void newPaid;
        continue;
      }
      case 'expenses': {
        if (!can('keuangan.manage')) return 'Anda tidak memiliki izin mengelola keuangan.';
        continue;
      }
      case 'attendances': {
        if (!can('sdm.view')) return 'Anda tidak memiliki izin mengakses data SDM.';
        if (remove) {
          if (old && old.data.userId !== me && !can('sdm.manage')) return 'Anda hanya boleh menghapus absensi sendiri.';
          continue;
        }
        if (old) {
          if (old.data.userId !== me && !can('sdm.manage')) return 'Anda hanya boleh mengubah absensi sendiri.';
          if (data.userId !== undefined && data.userId !== old.data.userId && !can('sdm.manage')) return 'Pemilik absensi tidak bisa diubah.';
        } else if (data.userId !== undefined && data.userId !== me && !can('sdm.manage')) {
          return 'Anda hanya boleh mencatat absensi sendiri.';
        }
        continue;
      }
      case 'leaves': {
        if (!can('sdm.view')) return 'Anda tidak memiliki izin mengakses data SDM.';
        if (remove) {
          if (!old) continue;
          if (old.data.userId !== me && !can('sdm.manage')) return 'Anda hanya boleh menghapus cuti sendiri.';
          if ((old.data.status || 'pending') !== 'pending' && !can('sdm.manage') && !can('cuti.approve')) {
            return 'Cuti yang sudah diputuskan hanya bisa dibatalkan Pemilik atau Pengelola.';
          }
          continue;
        }
        if (!old) {
          if (data.userId !== undefined && data.userId !== me && !can('sdm.manage')) return 'Anda hanya boleh mengajukan cuti sendiri.';
          if ((data.status || 'pending') !== 'pending' && !can('cuti.approve')) return 'Persetujuan cuti hanya bisa dilakukan yang berwenang.';
          continue;
        }
        if (old.data.userId !== me && !can('sdm.manage') && !can('cuti.approve')) return 'Anda hanya boleh mengubah cuti sendiri.';
        if (data.userId !== undefined && data.userId !== old.data.userId && !can('sdm.manage')) return 'Pemilik cuti tidak bisa diubah.';
        if ((data.status || 'pending') !== (old.data.status || 'pending') && !can('cuti.approve')) {
          return 'Persetujuan cuti hanya bisa dilakukan yang berwenang.';
        }
        if (old.data.status !== 'pending' && (data.status || 'pending') === 'pending' && !can('cuti.approve')) {
          return 'Cuti yang sudah diputuskan tidak bisa dikembalikan ke pending.';
        }
        continue;
      }
      case 'automations': {
        if (!can('otomasi.manage')) return 'Anda tidak memiliki izin mengelola otomasi.';
        if (remove) continue;
        const trigger = data.trigger !== undefined ? String(data.trigger) : String(old?.data.trigger ?? 'status_changed');
        if (!AUTOMATION_TRIGGERS.includes(trigger)) return 'Pemicu otomasi tidak valid.';
        const action = data.action !== undefined ? String(data.action) : String(old?.data.action ?? 'notify_assignee');
        if (!AUTOMATION_ACTIONS.includes(action)) return 'Aksi otomasi tidak valid.';
        const triggerValue = data.triggerValue !== undefined ? str(data.triggerValue) : str(old?.data.triggerValue);
        if (data.triggerValue !== undefined && data.triggerValue !== null && data.triggerValue !== '' && typeof data.triggerValue !== 'string') {
          return 'Nilai pemicu otomasi tidak valid.';
        }
        if (trigger === 'status_changed' && triggerValue && !TASK_STATUSES.includes(triggerValue)) return 'Status pemicu otomasi tidak valid.';
        if (data.actionValue !== undefined && data.actionValue !== null && data.actionValue !== '' && typeof data.actionValue !== 'string') {
          return 'Nilai aksi otomasi tidak valid.';
        }
        const actionValue = data.actionValue !== undefined ? str(data.actionValue) : str(old?.data.actionValue);
        if (action === 'set_status') {
          if (!actionValue || !TASK_STATUSES.includes(actionValue)) return 'Status aksi otomasi tidak valid.';
        } else if (action === 'set_priority') {
          if (!actionValue || !PRIORITIES.includes(actionValue)) return 'Prioritas aksi otomasi tidak valid.';
        }
        if (data.condition !== undefined && data.condition !== null) {
          if (!plainObj(data.condition)) return 'Kondisi otomasi tidak valid.';
          const cond = data.condition;
          if (cond.projectId !== undefined && cond.projectId !== null && cond.projectId !== '') {
            const condProject = await pendingProject(wsId, changes, String(cond.projectId));
            if (!condProject) return 'Proyek kondisi otomasi tidak ditemukan.';
          }
          if (cond.priority !== undefined && cond.priority !== null && cond.priority !== '' && !PRIORITIES.includes(String(cond.priority))) {
            return 'Prioritas kondisi otomasi tidak valid.';
          }
          if (cond.type !== undefined && cond.type !== null && cond.type !== '' && !ISSUE_TYPES.includes(String(cond.type))) {
            return 'Jenis tugas kondisi otomasi tidak valid.';
          }
        }
        if (data.projectId !== undefined && data.projectId !== null && data.projectId !== '') {
          const ruleProject = await pendingProject(wsId, changes, String(data.projectId));
          if (!ruleProject) return 'Proyek otomasi tidak ditemukan.';
        }
        continue;
      }
      default:
        continue;
    }
  }
  return null;
}

/** Kembalikan field terlarang ke nilai lama (atau bawaan aman untuk data baru). */
async function restoreProtected(user: NonNullable<AuthRequest['user']>, changes: any[]): Promise<void> {
  const wsId = BigInt(user.workspace_id);
  const me = `u${user.id}`;
  const can = (code: string) => hasPermission(user, code);

  for (const ch of changes) {
    if (!ch.data) continue;
    const c = ch.c;

    if (c === 'workspace') {
      if (!can('modul.manage')) delete ch.data.enabledModules;
      if (!can('waktu.manage_rates')) delete ch.data.hourlyRate;
      continue;
    }

    if (c === 'projects') {
      const old = await existingRecord(wsId, 'projects', ch.id);
      if (old) {
        if (ch.data.name === undefined) ch.data.name = old.data.name;
        if (ch.data.status === undefined) ch.data.status = old.data.status;
      }
      if (!can('proyek.portal_manage')) {
        if (old) {
          if ('clientPortalEnabled' in ch.data) ch.data.clientPortalEnabled = old.data.clientPortalEnabled;
          if ('portalToken' in ch.data) ch.data.portalToken = old.data.portalToken;
        } else {
          delete ch.data.clientPortalEnabled;
          delete ch.data.portalToken;
        }
      }
      if (!can('keuangan.view')) {
        if (old) { if ('budget' in ch.data) ch.data.budget = old.data.budget; }
        else delete ch.data.budget;
      }
      const access = old ? await projectAccessOf(user, wsId, ch.id) : null;
      const roleAllowsManage = !old || access?.role === null || access?.role === 'manager';
      const canManageMembers = can('proyek.manage_members') && roleAllowsManage;
      if (!canManageMembers) {
        if (old) {
          if ('memberIds' in ch.data) ch.data.memberIds = old.data.memberIds;
          if ('members' in ch.data) ch.data.members = old.data.members;
        } else {
          ch.data.memberIds = [me];
          ch.data.members = [{ userId: me, role: 'manager' }];
        }
      }
      continue;
    }

    if (c === 'members') {
      // Role tidak pernah diubah lewat koleksi members (perubahan peran lewat REST /members/:id).
      if ('role' in ch.data) delete ch.data.role;
      continue;
    }

    if (c === 'leaves') {
      const old = await existingRecord(wsId, 'leaves', ch.id);
      if (old) {
        // Field yang tidak dikirim (mis. saat menyetujui dari layar yang datanya belum lengkap) tidak menghapus data lama.
        if (ch.data.type === undefined) ch.data.type = old.data.type;
        if (ch.data.reason === undefined) ch.data.reason = old.data.reason;
        if (ch.data.status === undefined) ch.data.status = old.data.status;
      }
      continue;
    }
  }
}

export async function pull(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!req.user || !wsId) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }

  const [ws, loaded, count, p] = await Promise.all([
    prisma.workspaces.findUnique({ where: { id: BigInt(wsId) }, select: { rev: true } }),
    loadCollections(BigInt(wsId)),
    domainCount(BigInt(wsId)),
    planOf(BigInt(wsId)),
  ]);

  const out = loaded.collections;
  out.workspace = out.workspace.map((w) => stampWorkspaceRecord(w, p));
  applyVisibility(BigInt(wsId), req.user, out);

  res.json({
    empty: count === 0,
    rev: ws?.rev ? Number(ws.rev) : 0,
    role: req.user.role,
    roleName: req.user.role_name ?? req.user.role,
    permissions: req.user.permissions,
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

  // Urutkan agar dependensi (space/client/project/sprint) dibuat sebelum entitas yang merujuknya.
  const order: Record<string, number> = {
    workspace: 0, members: 1, spaces: 2, clients: 3, projects: 4, sprints: 5, components: 6, versions: 7,
    savedFilters: 8, deals: 9, tasks: 10, comments: 11, activities: 12, notifications: 13, timeEntries: 14,
    invoices: 15, expenses: 16, attendances: 17, leaves: 18, automations: 19,
  };
  changes.sort((a: any, b: any) => {
    const diff = (order[a.c] ?? 99) - (order[b.c] ?? 99);
    if (diff !== 0) return diff;
    if (a.c === 'tasks' && b.c === 'tasks') {
      // Epic dibuat lebih dulu agar tugas anak bisa merujuknya dalam push yang sama.
      return Number(b.data?.type === 'epic' ? 1 : 0) - Number(a.data?.type === 'epic' ? 1 : 0);
    }
    return 0;
  });

  const invalid = badAvatar(changes);
  if (invalid) { res.status(422).json({ message: invalid }); return; }

  const denial = await denied(user, changes);
  if (denial) { res.status(403).json({ message: denial }); return; }

  const memberError = await validateProjectMembers(wsId, changes);
  if (memberError) { res.status(422).json({ message: memberError }); return; }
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
