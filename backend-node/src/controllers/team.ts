import { emailLayout, escapeHtml, sendMail } from '../mail';
import { Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { parseEmail, parseId } from '../validation';
import { bumpRev } from '../services/rev';
import { memberLimitError } from '../services/workspacePlan';
import { addMember, effectiveRole, leaveWorkspace, membershipOf } from '../services/membership';
import { presentUser } from './auth';

export const INVITE_DAYS = 7;

function isOwner(user: any): boolean {
  return user.role === 'owner' || user.role === 'superadmin';
}
function isAdmin(user: any): boolean {
  return isOwner(user) || user.role === 'admin';
}

function randomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += chars[bytes[i] % chars.length];
  return out;
}

export async function members(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(401).json({ message: 'Sesi tidak valid.' }); return; }

  const rows = await prisma.workspace_members.findMany({
    where: { workspace_id: BigInt(wsId) },
    orderBy: { id: 'asc' },
    select: { role: true, user: { select: { id: true, name: true, email: true, email_verified_at: true, is_superadmin: true } } },
  });
  res.json({
    members: rows.map((r) => ({
      id: Number(r.user.id),
      name: r.user.name,
      email: r.user.email,
      role: effectiveRole(r.user, r.role),
    })),
  });
}

export async function updateMember(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isOwner(user)) {
    res.status(403).json({ message: 'Hanya pemilik yang boleh mengubah peran.' });
    return;
  }
  const targetId = parseId(req.params.id);
  if (targetId === null) { res.status(404).json({ message: 'Anggota tidak ditemukan.' }); return; }
  const { role } = req.body;
  if (role !== 'admin' && role !== 'member') { res.status(422).json({ message: 'Peran tidak valid.' }); return; }

  const member = await prisma.workspace_members.findFirst({
    where: { user_id: targetId, workspace_id: user.workspace_id },
  });
  if (!member) { res.status(404).json({ message: 'Anggota tidak ditemukan.' }); return; }
  if (member.role === 'owner') { res.status(422).json({ message: 'Peran pemilik tidak bisa diubah.' }); return; }

  await prisma.workspace_members.update({ where: { id: member.id }, data: { role } });
  if (user.workspace_id) await bumpRev(user.workspace_id);
  res.json({ ok: true });
}

export async function removeMember(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isAdmin(user)) {
    res.status(403).json({ message: 'Hanya pemilik atau admin yang boleh melakukan ini.' });
    return;
  }
  const targetId = parseId(req.params.id);
  if (targetId === null) { res.status(404).json({ message: 'Anggota tidak ditemukan.' }); return; }

  const membership = await prisma.workspace_members.findFirst({
    where: { user_id: targetId, workspace_id: user.workspace_id },
    select: { id: true, role: true, user: { select: { id: true, name: true } } },
  });
  if (!membership) { res.status(404).json({ message: 'Anggota tidak ditemukan.' }); return; }
  if (membership.role === 'owner' || membership.user.id === user.id) {
    res.status(422).json({ message: 'Pemilik atau diri sendiri tidak bisa dikeluarkan.' });
    return;
  }

  await leaveWorkspace(membership.user.id, BigInt(user.workspace_id!));
  if (user.workspace_id) await bumpRev(user.workspace_id);
  res.json({ ok: true });
}

// ─── Undangan ───

export async function invites(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isOwner(user) || !user.workspace_id) {
    res.status(403).json({ message: 'Hanya pemilik yang boleh melakukan ini.' });
    return;
  }
  const rows = await prisma.invites.findMany({
    where: { workspace_id: user.workspace_id, accepted_at: null, expires_at: { gt: new Date() } },
    orderBy: { id: 'desc' },
    select: { id: true, email: true, role: true, token: true, created_at: true },
  });
  res.json({
    invites: rows.map((r) => ({
      id: Number(r.id), email: r.email, role: r.role, token: r.token,
      created_at: r.created_at ? r.created_at.toISOString() : '',
    })),
  });
}

export async function invite(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isOwner(user) || !user.workspace_id) {
    res.status(403).json({ message: 'Hanya pemilik workspace yang boleh mengundang anggota.' });
    return;
  }
  const email = parseEmail(req.body?.email);
  const role = req.body?.role;
  if (!email) { res.status(422).json({ message: 'Email tidak valid.' }); return; }
  if (role !== 'admin' && role !== 'member') { res.status(422).json({ message: 'Peran harus admin atau member.' }); return; }

  const limit = await memberLimitError(user.workspace_id, 1, true, email.toLowerCase());
  if (limit) { res.status(402).json({ message: limit }); return; }
  const existingUser = await prisma.users.findUnique({ where: { email: email.toLowerCase() }, select: { id: true } });
  if (existingUser && (await membershipOf(prisma, user.workspace_id, existingUser.id))) {
    res.status(422).json({ message: 'Email ini sudah menjadi anggota workspace ini.' });
    return;
  }

  const wsId = user.workspace_id;
  await prisma.invites.deleteMany({ where: { workspace_id: wsId, email: email.toLowerCase(), accepted_at: null } });
  const token = randomString(32);
  await prisma.invites.create({
    data: {
      workspace_id: wsId, email: email.toLowerCase(), role, token, invited_by: user.id,
      expires_at: new Date(Date.now() + INVITE_DAYS * 864e5),
    },
  });

  const ws = await prisma.workspaces.findUnique({ where: { id: wsId }, select: { name: true } });
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
  const link = `${frontendUrl}/#/gabung/${token}`;
  const wsName = ws?.name || 'Workspace';
  const to = email.toLowerCase();
  const roleLabel = role === 'admin' ? 'Admin' : 'Anggota';
  const emailed = await sendMail(
    to,
    `${user.name} mengundang Anda ke ${wsName} di Rampung`,
    `Halo,\n\n${user.name} mengundang Anda bergabung ke workspace "${wsName}" di Rampung sebagai ${roleLabel}.\n\n${existingUser ? 'Masuk dan terima undangan' : 'Buat akun'} lewat tautan berikut (khusus untuk ${to}):\n${link}\n\nSalam,\nTim Rampung`,
    emailLayout({
      preheader: `${escapeHtml(user.name)} mengundang Anda ke ${escapeHtml(wsName)}.`,
      title: `Anda diundang ke ${escapeHtml(wsName)}`,
      bodyHtml: `<p style="margin:0 0 12px;"><b>${escapeHtml(user.name)}</b> mengundang Anda bergabung ke workspace <b>${escapeHtml(wsName)}</b> di Rampung sebagai <b>${roleLabel}</b>.</p><p style="margin:0;">Rampung membantu tim merencanakan proyek, membagi tugas, dan memantau progres sampai rampung.</p>`,
      buttonText: 'Gabung ke tim',
      buttonUrl: link,
      footnote: existingUser
        ? `Undangan ini khusus untuk <b>${escapeHtml(to)}</b>. Masuk dengan akun Rampung Anda yang memakai email ini; workspace Anda yang lain tetap ada. Jika Anda tidak mengenal pengirimnya, abaikan saja email ini.`
        : `Undangan ini khusus untuk <b>${escapeHtml(to)}</b> — daftar dengan email yang sama. Jika Anda tidak mengenal pengirimnya, abaikan saja email ini.`,
    }),
  );
  if (!emailed) console.log(`[INVITE] SMTP belum dikonfigurasi/gagal. Tautan untuk ${email}: ${link}`);
  res.status(201).json({ token, email: email.toLowerCase(), role, emailed });
}

export async function revokeInvite(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isOwner(user) || !user.workspace_id) {
    res.status(403).json({ message: 'Hanya pemilik yang boleh melakukan ini.' });
    return;
  }
  const id = parseId(req.params.id);
  if (id === null) { res.status(404).json({ message: 'Undangan tidak ditemukan.' }); return; }
  await prisma.invites.deleteMany({ where: { id, workspace_id: user.workspace_id } });
  res.json({ ok: true });
}

export async function showInvite(req: AuthRequest, res: Response): Promise<void> {
  const token = String(req.params.token || '');
  const inv = await prisma.invites.findFirst({ where: { token, accepted_at: null, expires_at: { gt: new Date() } } });
  if (!inv) { res.status(404).json({ message: 'Undangan tidak valid atau sudah dipakai.' }); return; }
  const [ws, account] = await Promise.all([
    prisma.workspaces.findUnique({ where: { id: inv.workspace_id }, select: { name: true } }),
    prisma.users.findUnique({ where: { email: inv.email.toLowerCase() }, select: { id: true } }),
  ]);
  res.json({
    email: inv.email,
    role: inv.role,
    workspace_name: ws?.name || 'Workspace',
    has_account: !!account,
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
      await addMember(tx, inv.workspace_id, user.id, inv.role === 'admin' ? 'admin' : 'member');
      await tx.invites.update({ where: { id: inv.id }, data: { accepted_at: new Date() } });
    });
    await bumpRev(inv.workspace_id);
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
