import { emailLayout, escapeHtml, sendMail } from '../mail';
import { Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { parseEmail, parseId } from '../validation';
import { bumpRev } from '../services/rev';
import { memberLimitError } from '../services/workspacePlan';
import { addMember, leaveWorkspace, membershipOf } from '../services/membership';
import { hasPermission, resolveMemberAccess } from '../services/authz';
import { recordAudit } from '../services/audit';
import { applyInviteProject, isProjectRole, normalizeProjectRole, type ProjectRole } from '../services/projectAccess';
import { presentUser } from './auth';

export const INVITE_DAYS = 7;

const PROJECT_ROLE_LABEL: Record<ProjectRole, string> = {
  manager: 'Manajer',
  member: 'Anggota',
  viewer: 'Penonton',
};

/** Proyek pilihan pengundang: harus ada di workspace yang sama dan belum dihapus. */
async function inviteProject(
  workspaceId: bigint,
  rawProjectId: unknown,
  rawProjectRole: unknown,
): Promise<{ error: string } | { id: bigint; rid: string; name: string; role: ProjectRole } | null> {
  const empty = rawProjectId === undefined || rawProjectId === null || rawProjectId === '';
  if (empty) return null;
  if (typeof rawProjectId !== 'string' && typeof rawProjectId !== 'number') return { error: 'Proyek tidak valid.' };
  const key = String(rawProjectId).trim();
  if (!key || key.length > 100) return { error: 'Proyek tidak valid.' };
  const project = await prisma.projects.findFirst({
    where: { workspace_id: workspaceId, rid: key, deleted_at: null },
    select: { id: true, rid: true, name: true },
  });
  if (!project) return { error: 'Proyek tidak ditemukan di workspace ini.' };
  if (rawProjectRole !== undefined && rawProjectRole !== null && rawProjectRole !== '' && !isProjectRole(rawProjectRole)) {
    return { error: 'Peran proyek tidak valid.' };
  }
  return { id: project.id, rid: project.rid ?? key, name: project.name, role: normalizeProjectRole(rawProjectRole ?? 'member') };
}

function randomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += chars[bytes[i] % chars.length];
  return out;
}

const forbid = (res: Response, message: string) => { res.status(403).json({ message }); };

/** Daftar anggota + peran (butuh anggota.view). */
export async function members(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  const wsId = user?.workspace_id;
  if (!user || !wsId) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'anggota.view')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin melihat anggota.'); return; }

  const rows = await prisma.workspace_members.findMany({
    where: { workspace_id: BigInt(wsId) },
    orderBy: { id: 'asc' },
    include: { user: { select: { id: true, name: true, email: true, email_verified_at: true } }, role_ref: { select: { id: true, key: true, name: true, is_owner: true } } },
  });
  const members = [];
  for (const r of rows) {
    const access = await resolveMemberAccess(r);
    members.push({
      id: Number(r.user.id),
      name: r.user.name,
      email: r.user.email,
      role: access.key,
      role_name: access.name,
      role_id: access.roleId === null ? null : Number(access.roleId),
      is_owner: access.isOwner,
    });
  }
  res.json({ members });
}

/** Ubah peran anggota lain. Butuh anggota.role. Pemilik tidak bisa diubah; peran owner tidak bisa diberikan lewat rute ini. */
export async function updateMember(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'anggota.role')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengubah peran anggota.'); return; }
  const targetId = parseId(req.params.id);
  if (targetId === null) { res.status(404).json({ message: 'Anggota tidak ditemukan.' }); return; }
  if (targetId === user.id) { res.status(422).json({ message: 'Anda tidak dapat mengubah peran sendiri.' }); return; }

  const member = await prisma.workspace_members.findFirst({
    where: { user_id: targetId, workspace_id: user.workspace_id },
  });
  if (!member) { res.status(404).json({ message: 'Anggota tidak ditemukan.' }); return; }
  const current = await resolveMemberAccess(member);
  if (current.isOwner) { res.status(422).json({ message: 'Peran pemilik tidak bisa diubah.' }); return; }

  const roleIdRaw = req.body?.roleId;
  const roleKeyRaw = req.body?.role;
  let role: { id: bigint; key: string; name: string; is_owner: boolean } | null = null;
  if (roleIdRaw !== undefined && roleIdRaw !== null) {
    const rid = parseId(String(roleIdRaw));
    if (rid === null) { res.status(422).json({ message: 'Peran tidak valid.' }); return; }
    role = await prisma.roles.findFirst({ where: { id: rid, workspace_id: user.workspace_id }, select: { id: true, key: true, name: true, is_owner: true } });
  } else if (typeof roleKeyRaw === 'string' && roleKeyRaw) {
    role = await prisma.roles.findFirst({ where: { workspace_id: user.workspace_id, key: roleKeyRaw }, select: { id: true, key: true, name: true, is_owner: true } });
  }
  if (!role) { res.status(422).json({ message: 'Peran tidak ditemukan di workspace ini.' }); return; }
  if (role.is_owner) { res.status(422).json({ message: 'Peran Pemilik tidak dapat diberikan melalui pengaturan anggota.' }); return; }

  await prisma.workspace_members.update({
    where: { id: member.id },
    data: { role_id: role.id, role: role.key === 'admin' ? 'admin' : 'member' },
  });
  await recordAudit({
    workspaceId: user.workspace_id, actorId: user.id, action: 'member.role_changed',
    targetType: 'user', targetId: targetId, meta: { from: current.key, to: role.key, roleId: Number(role.id) }, ip: httpIp(req),
  });
  await bumpRev(user.workspace_id);
  res.json({ ok: true, role: role.key, role_name: role.name, role_id: Number(role.id) });
}

/** Keluarkan anggota (butuh anggota.manage). Pemilik dan diri sendiri tidak bisa dikeluarkan. */
export async function removeMember(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'anggota.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengeluarkan anggota.'); return; }
  const targetId = parseId(req.params.id);
  if (targetId === null) { res.status(404).json({ message: 'Anggota tidak ditemukan.' }); return; }

  const membership = await prisma.workspace_members.findFirst({
    where: { user_id: targetId, workspace_id: user.workspace_id },
    include: { user: { select: { id: true, name: true } } },
  });
  if (!membership) { res.status(404).json({ message: 'Anggota tidak ditemukan.' }); return; }
  const access = await resolveMemberAccess(membership);
  if (access.isOwner || membership.user.id === user.id) {
    res.status(422).json({ message: 'Pemilik atau diri sendiri tidak bisa dikeluarkan.' });
    return;
  }

  await leaveWorkspace(membership.user.id, BigInt(user.workspace_id));
  await recordAudit({
    workspaceId: user.workspace_id, actorId: user.id, action: 'member.removed',
    targetType: 'user', targetId, meta: { role: access.key }, ip: httpIp(req),
  });
  await bumpRev(user.workspace_id);
  res.json({ ok: true });
}

// ─── Undangan ───

export async function invites(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'anggota.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengelola undangan.'); return; }
  const rows = await prisma.invites.findMany({
    where: { workspace_id: user.workspace_id, accepted_at: null, expires_at: { gt: new Date() } },
    orderBy: { id: 'desc' },
    select: { id: true, email: true, role: true, role_id: true, project_id: true, project_role: true, token: true, created_at: true, role_ref: { select: { key: true, name: true } } },
  });
  const projectIds = rows.map((r) => r.project_id).filter((id): id is bigint => id !== null);
  const projectRows = projectIds.length
    ? await prisma.projects.findMany({ where: { workspace_id: user.workspace_id, id: { in: projectIds }, deleted_at: null }, select: { id: true, rid: true, name: true } })
    : [];
  const projectById = new Map(projectRows.map((p) => [p.id, p]));
  res.json({
    invites: rows.map((r) => {
      const proj = r.project_id ? projectById.get(r.project_id) : undefined;
      const projectRole = proj ? normalizeProjectRole(r.project_role ?? 'member') : null;
      return {
        id: Number(r.id), email: r.email, role: r.role_ref?.key ?? r.role, role_name: r.role_ref?.name ?? (r.role === 'admin' ? 'Pengelola' : 'Anggota'),
        role_id: r.role_id === null ? null : Number(r.role_id),
        project_id: proj ? proj.rid : null,
        project_name: proj?.name ?? null,
        project_role: projectRole,
        project_role_name: projectRole ? PROJECT_ROLE_LABEL[projectRole] : null,
        token: r.token,
        created_at: r.created_at ? r.created_at.toISOString() : '',
      };
    }),
  });
}

export async function invite(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'anggota.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengundang anggota.'); return; }
  const email = parseEmail(req.body?.email);
  if (!email) { res.status(422).json({ message: 'Email tidak valid.' }); return; }

  // Peran tujuan: roleId (disarankan) atau key peran. Tidak boleh mengundang sebagai Pemilik.
  type InviteRoleRow = { id: bigint; key: string; name: string; is_owner: boolean; permissions: Array<{ code: string }> };
  const roleSelect = { id: true, key: true, name: true, is_owner: true, permissions: { select: { code: true } } } as const;
  let role: InviteRoleRow | null = null;
  const roleIdRaw = req.body?.roleId;
  const roleKeyRaw = req.body?.role;
  if (roleIdRaw !== undefined && roleIdRaw !== null) {
    const rid = parseId(String(roleIdRaw));
    if (rid !== null) role = await prisma.roles.findFirst({ where: { id: rid, workspace_id: user.workspace_id }, select: roleSelect });
  } else {
    const key = typeof roleKeyRaw === 'string' && roleKeyRaw ? roleKeyRaw : 'member';
    role = await prisma.roles.findFirst({ where: { workspace_id: user.workspace_id, key }, select: roleSelect });
  }
  if (!role) { res.status(422).json({ message: 'Peran tidak ditemukan di workspace ini.' }); return; }
  if (role.is_owner) { res.status(422).json({ message: 'Tidak dapat mengundang sebagai Pemilik.' }); return; }

  const limit = await memberLimitError(user.workspace_id, 1, true, email.toLowerCase());
  if (limit) { res.status(402).json({ message: limit }); return; }
  const existingUser = await prisma.users.findUnique({ where: { email: email.toLowerCase() }, select: { id: true } });
  if (existingUser && (await membershipOf(prisma, user.workspace_id, existingUser.id))) {
    res.status(422).json({ message: 'Email ini sudah menjadi anggota workspace ini.' });
    return;
  }

  // Proyek tujuan ditentukan pengundang (opsional untuk kompatibilitas undangan lama).
  const projectPick = await inviteProject(user.workspace_id, req.body?.projectId, req.body?.projectRole);
  if (projectPick && 'error' in projectPick) { res.status(422).json({ message: projectPick.error }); return; }
  // Peran yang dibatasi proyek (proyek.scope_assigned) tidak akan melihat proyek apa pun tanpa proyek tujuan.
  if (role.permissions.some((p) => p.code === 'proyek.scope_assigned') && !projectPick) {
    res.status(422).json({ message: 'Peran ini hanya melihat proyek yang ditugaskan. Pilih proyek untuk undangan ini.' });
    return;
  }

  const wsId = user.workspace_id;
  await prisma.invites.deleteMany({ where: { workspace_id: wsId, email: email.toLowerCase(), accepted_at: null } });
  const token = randomString(32);
  const legacy = role.key === 'admin' ? 'admin' : 'member';
  await prisma.invites.create({
    data: {
      workspace_id: wsId, email: email.toLowerCase(), role: legacy, role_id: role.id, token, invited_by: user.id,
      project_id: projectPick ? projectPick.id : null,
      project_role: projectPick ? projectPick.role : null,
      expires_at: new Date(Date.now() + INVITE_DAYS * 864e5),
    },
  });
  await recordAudit({
    workspaceId: wsId, actorId: user.id, action: 'member.invited',
    targetType: 'invite', targetId: email.toLowerCase(),
    meta: { role: role.key, ...(projectPick ? { projectId: Number(projectPick.id), projectRole: projectPick.role } : {}) }, ip: httpIp(req),
  });

  const ws = await prisma.workspaces.findUnique({ where: { id: wsId }, select: { name: true } });
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
  const link = `${frontendUrl}/#/gabung/${token}`;
  const wsName = ws?.name || 'Workspace';
  const to = email.toLowerCase();
  const roleLabel = role.name;
  const projectLine = projectPick ? ` pada proyek "${projectPick.name}" sebagai ${PROJECT_ROLE_LABEL[projectPick.role]}` : '';
  const emailed = await sendMail(
    to,
    `${user.name} mengundang Anda ke ${wsName} di Rampung`,
    `Halo,\n\n${user.name} mengundang Anda bergabung ke workspace "${wsName}" di Rampung sebagai ${roleLabel}${projectLine}.\n\n${existingUser ? 'Masuk dan terima undangan' : 'Buat akun'} lewat tautan berikut (khusus untuk ${to}):\n${link}\n\nSalam,\nTim Rampung`,
    emailLayout({
      preheader: `${escapeHtml(user.name)} mengundang Anda ke ${escapeHtml(wsName)}.`,
      title: `Anda diundang ke ${escapeHtml(wsName)}`,
      bodyHtml: `<p style="margin:0 0 12px;"><b>${escapeHtml(user.name)}</b> mengundang Anda bergabung ke workspace <b>${escapeHtml(wsName)}</b> di Rampung sebagai <b>${escapeHtml(roleLabel)}</b>${projectPick ? ` pada proyek <b>${escapeHtml(projectPick.name)}</b> sebagai <b>${escapeHtml(PROJECT_ROLE_LABEL[projectPick.role])}</b>` : ''}.</p><p style="margin:0;">Rampung membantu tim merencanakan proyek, membagi tugas, dan memantau progres sampai rampung.</p>`,
      buttonText: 'Gabung ke tim',
      buttonUrl: link,
      footnote: existingUser
        ? `Undangan ini khusus untuk <b>${escapeHtml(to)}</b>. Masuk dengan akun Rampung Anda yang memakai email ini; workspace Anda yang lain tetap ada. Jika Anda tidak mengenal pengirimnya, abaikan saja email ini.`
        : `Undangan ini khusus untuk <b>${escapeHtml(to)}</b> — daftar dengan email yang sama. Jika Anda tidak mengenal pengirimnya, abaikan saja email ini.`,
    }),
  );
  if (!emailed) console.log(`[INVITE] SMTP belum dikonfigurasi/gagal. Tautan untuk ${email}: ${link}`);
  res.status(201).json({
    token, email: email.toLowerCase(), role: role.key, role_name: role.name, role_id: Number(role.id),
    project_id: projectPick?.rid ?? null,
    project_name: projectPick?.name ?? null,
    project_role: projectPick?.role ?? null,
    project_role_name: projectPick ? PROJECT_ROLE_LABEL[projectPick.role] : null,
    emailed,
  });
}

export async function revokeInvite(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !user.workspace_id) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  if (!hasPermission(user, 'anggota.manage')) { forbid(res, 'Akses ditolak: Anda tidak memiliki izin mengelola undangan.'); return; }
  const id = parseId(req.params.id);
  if (id === null) { res.status(404).json({ message: 'Undangan tidak ditemukan.' }); return; }
  await prisma.invites.deleteMany({ where: { id, workspace_id: user.workspace_id } });
  res.json({ ok: true });
}

export async function showInvite(req: AuthRequest, res: Response): Promise<void> {
  const token = String(req.params.token || '');
  const inv = await prisma.invites.findFirst({
    where: { token, accepted_at: null, expires_at: { gt: new Date() } },
    include: { role_ref: { select: { key: true, name: true } } },
  });
  if (!inv) { res.status(404).json({ message: 'Undangan tidak valid atau sudah dipakai.' }); return; }
  const [ws, account, project] = await Promise.all([
    prisma.workspaces.findUnique({ where: { id: inv.workspace_id }, select: { name: true } }),
    prisma.users.findUnique({ where: { email: inv.email.toLowerCase() }, select: { id: true } }),
    inv.project_id
      ? prisma.projects.findFirst({ where: { id: inv.project_id, workspace_id: inv.workspace_id, deleted_at: null }, select: { rid: true, name: true } })
      : Promise.resolve(null),
  ]);
  const projectRole = project ? normalizeProjectRole(inv.project_role ?? 'member') : null;
  res.json({
    email: inv.email,
    role: inv.role_ref?.key ?? inv.role,
    role_name: inv.role_ref?.name ?? (inv.role === 'admin' ? 'Pengelola' : 'Anggota'),
    workspace_name: ws?.name || 'Workspace',
    has_account: !!account,
    project_id: project?.rid ?? null,
    project_name: project?.name ?? null,
    project_role: projectRole,
    project_role_name: projectRole ? PROJECT_ROLE_LABEL[projectRole] : null,
  });
}

/** Akun yang sudah ada menerima undangan: menjadi anggota workspace tersebut, workspace lainnya tetap. */
export async function acceptInvite(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user!;
  const token = req.body?.token;
  if (typeof token !== 'string' || !token || token.length > 64) {
    res.status(422).json({ message: 'Undangan tidak valid atau sudah dipakai.' });
    return;
  }
  const inv = await prisma.invites.findUnique({ where: { token } });
  if (!inv) {
    res.status(422).json({ message: 'Undangan tidak valid atau sudah dipakai.' });
    return;
  }
  if (inv.email.toLowerCase() !== user.email.toLowerCase()) {
    res.status(403).json({ message: `Undangan ini untuk ${inv.email}. Anda masuk sebagai ${user.email}.` });
    return;
  }
  const already = await membershipOf(prisma, inv.workspace_id, user.id);
  if ((inv.accepted_at || inv.expires_at.getTime() <= Date.now()) && !already) {
    res.status(422).json({ message: 'Undangan tidak valid atau sudah dipakai.' });
    return;
  }
  if (!already) {
    const limit = await memberLimitError(inv.workspace_id, 1, false);
    if (limit) {
      res.status(402).json({ message: limit });
      return;
    }
    await prisma.$transaction(async (tx) => {
      await addMember(tx, inv.workspace_id, user.id, inv.role_id ?? (inv.role === 'admin' ? 'admin' : 'member'));
      await applyInviteProject(tx, inv, user.id);
      await tx.invites.update({ where: { id: inv.id }, data: { accepted_at: new Date() } });
    });
    await bumpRev(inv.workspace_id);
  } else {
    // Undangan yang sama dibuka ulang oleh anggota: pastikan proyek pilihan pengundang tetap terpasang.
    await applyInviteProject(prisma, inv, user.id);
  }
  await prisma.users.update({ where: { id: user.id }, data: { default_workspace_id: inv.workspace_id } });
  const fresh = await prisma.users.findUniqueOrThrow({ where: { id: user.id } });
  res.json({ workspace_id: Number(inv.workspace_id), user: await presentUser(fresh) });
}

// ─── Personal API Tokens ───

export async function tokens(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  const rows = await prisma.api_tokens.findMany({
    where: { user_id: user.id, name: { not: null } },
    orderBy: { id: 'desc' },
    select: { id: true, name: true, created_at: true, last_used_at: true },
  });
  res.json({
    tokens: rows.map((r) => ({
      id: Number(r.id), name: r.name,
      created_at: r.created_at ? r.created_at.toISOString() : '',
      last_used_at: r.last_used_at ? r.last_used_at.toISOString() : null,
    })),
  });
}

export async function createToken(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  const { name } = req.body;
  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    res.status(422).json({ message: 'Nama token harus diisi.' });
    return;
  }
  const count = await prisma.api_tokens.count({ where: { user_id: user.id, name: { not: null } } });
  if (count >= 10) { res.status(422).json({ message: 'Maksimal 10 token API.' }); return; }

  const plain = `rmp_${randomString(40)}`;
  const hash = crypto.createHash('sha256').update(plain).digest('hex');
  await prisma.api_tokens.create({
    data: { user_id: user.id, name: name.trim().slice(0, 60), token_hash: hash, last_used_at: new Date() },
  });
  res.status(201).json({ token: plain });
}

export async function deleteToken(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }
  const id = parseId(req.params.id);
  if (id === null) { res.status(404).json({ message: 'Token tidak ditemukan.' }); return; }
  await prisma.api_tokens.deleteMany({ where: { id, user_id: user.id, name: { not: null } } });
  res.json({ ok: true });
}

function httpIp(req: AuthRequest): string | null {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim().slice(0, 64);
  return req.ip ? req.ip.slice(0, 64) : null;
}
