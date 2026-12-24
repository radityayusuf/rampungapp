import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { parseId, parseName } from '../validation';
import { planCodeOf } from '../services/workspacePlan';
import { bumpRev } from '../services/rev';
import {
  MAX_OWNED_WORKSPACES,
  createUserWorkspace,
  leaveWorkspace,
  membershipOf,
  workspacesOf,
} from '../services/membership';
import { resolveMemberAccess } from '../services/authz';

async function list(req: AuthRequest) {
  const user = req.user!;
  const rows = await workspacesOf(user.id);
  return rows.map(({ workspace: w, role, roleName, members }) => ({
    id: Number(w.id),
    name: w.name,
    role,
    role_name: roleName,
    plan: planCodeOf(w),
    members,
    current: w.id === BigInt(user.workspace_id!),
    isDefault: w.id === user.default_workspace_id,
  }));
}

/** Semua workspace yang diikuti akun ini (pemilih workspace). */
export async function listWorkspaces(req: AuthRequest, res: Response): Promise<void> {
  res.json({ workspaces: await list(req) });
}

/** Workspace baru dengan pembuatnya sebagai pemilik (paket Gratis). */
export async function createWorkspaceCtrl(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user!;
  const name = parseName(req.body?.name);
  if (!name) {
    res.status(422).json({ message: 'Nama workspace harus diisi (maksimal 100 karakter).' });
    return;
  }
  const owned = await prisma.workspace_members.count({
    where: { user_id: user.id, OR: [{ role_ref: { key: 'owner' } }, { role_id: null, role: 'owner' }] },
  });
  if (owned >= MAX_OWNED_WORKSPACES) {
    res.status(422).json({ message: `Satu akun maksimal memiliki ${MAX_OWNED_WORKSPACES} workspace.` });
    return;
  }
  const ws = await prisma.$transaction((tx) => createUserWorkspace(tx, user.id, name.trim()));
  res.status(201).json({ workspace: { id: Number(ws.id), name: ws.name } });
}

/** Simpan workspace yang dipakai terakhir sebagai bawaan saat masuk berikutnya / di perangkat lain. */
export async function setDefaultWorkspace(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user!;
  const id = parseId(req.params.id);
  if (id === null || !(await membershipOf(prisma, id, user.id))) {
    res.status(404).json({ message: 'Workspace tidak ditemukan.' });
    return;
  }
  await prisma.users.update({ where: { id: user.id }, data: { default_workspace_id: id } });
  res.json({ ok: true });
}

/** Keluar dari workspace. Pemilik tidak bisa keluar (workspace tidak boleh tanpa pemilik). */
export async function leaveWorkspaceCtrl(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user!;
  const id = parseId(req.params.id);
  const m = id === null ? null : await membershipOf(prisma, id, user.id);
  if (!m) {
    res.status(404).json({ message: 'Workspace tidak ditemukan.' });
    return;
  }
  const access = await resolveMemberAccess(m);
  if (access.isOwner) {
    res.status(422).json({ message: 'Pemilik tidak bisa keluar dari workspace miliknya.' });
    return;
  }
  await leaveWorkspace(user.id, m.workspace_id);
  await bumpRev(m.workspace_id);
  const fresh = await prisma.users.findUniqueOrThrow({ where: { id: user.id } });
  res.json({ ok: true, defaultWorkspaceId: fresh.default_workspace_id ? Number(fresh.default_workspace_id) : null });
}
