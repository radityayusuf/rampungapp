import { emailLayout, escapeHtml, sendMail } from '../mail';
import { Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { parseEmail, parseId } from '../validation';
import { bumpRev } from '../services/rev';
import { memberLimitError } from '../services/workspacePlan';
import { addMember, effectiveRole, leaveWorkspace, membershipOf } from '../services/memberships';
import { presentUser } from './auth';

function isAdmin(user: any): boolean {
  return user.role === 'owner' || user.role === 'admin' || user.role === 'superadmin';
}

function randomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  const randomBytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    result += chars[randomBytes[i] % chars.length];
  }
  return result;
}

export async function members(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) {
    res.status(401).json({ message: 'Sesi tidak valid.' });
    return;
  }

  const rows = await prisma.memberships.findMany({ where: { workspace_id: BigInt(wsId) }, orderBy: { id: 'asc' } });
  const users = await prisma.users.findMany({
    where: { id: { in: rows.map((r) => r.user_id) } },
    select: { id: true, name: true, email: true, role: true, email_verified_at: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));

  res.json({
    members: rows.filter((r) => byId.has(r.user_id)).map((r) => {
      const u = byId.get(r.user_id)!;
      return { id: Number(u.id), name: u.name, email: u.email, role: effectiveRole(u, r.role) };
    }),
  });
}

export async function updateMember(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || (user.role !== 'owner' && user.role !== 'superadmin')) {
    res.status(403).json({ message: 'Hanya pemilik yang boleh mengubah peran.' });
    return;
  }

  const targetId = parseId(req.params.id);
  if (targetId === null) {
    res.status(404).json({ message: 'Anggota tidak ditemukan.' });
    return;
  }
  const { role } = req.body;

  if (role !== 'admin' && role !== 'member') {
    res.status(422).json({ message: 'Peran tidak valid.' });
    return;
  }

  const member = await membershipOf(prisma, BigInt(user.workspace_id!), targetId);
  if (!member) {
    res.status(404).json({ message: 'Anggota tidak ditemukan.' });
    return;
  }

  if (member.role === 'owner') {
    res.status(422).json({ message: 'Peran pemilik tidak bisa diubah.' });
    return;
  }

  await prisma.memberships.update({ where: { id: member.id }, data: { role } });
  // Hak lihat data ikut berubah: layar anggota yang sedang terbuka harus menarik ulang.
  await bumpRev(member.workspace_id);

  res.json({ ok: true });
}

/**
 * Mengeluarkan anggota dari workspace ini saja. Akunnya tetap ada beserta workspace lain yang ia ikuti;
 * bila ini satu-satunya workspace, ia mendapat workspace pribadi yang bersih. Akses ke workspace ini langsung
 * tertutup (permintaan berikutnya ke workspace ini ditolak 403).
 */
export async function removeMember(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isAdmin(user)) {
    res.status(403).json({ message: 'Hanya pemilik atau admin yang boleh melakukan ini.' });
    return;
  }

  const targetId = parseId(req.params.id);
  if (targetId === null) {
    res.status(404).json({ message: 'Anggota tidak ditemukan.' });
    return;
  }
  const wsId = BigInt(user.workspace_id!);
  const member = await membershipOf(prisma, wsId, targetId);
  if (!member) {
    res.status(404).json({ message: 'Anggota tidak ditemukan.' });
    return;
  }

  if (member.role === 'owner' || member.user_id === user.id) {
    res.status(422).json({ message: 'Pemilik atau diri sendiri tidak bisa dikeluarkan.' });
    return;
  }

  await leaveWorkspace(member.user_id, wsId);
  await bumpRev(wsId);
  res.json({ ok: true });
}

// ─── Invites ───

export async function invites(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isAdmin(user) || !user.workspace_id) {
    res.status(403).json({ message: 'Hanya pemilik atau admin yang boleh melakukan ini.' });
    return;
  }

  const rows = await prisma.invites.findMany({
    where: {
      workspace_id: user.workspace_id,
      accepted_at: null,
    },
    orderBy: { id: 'desc' },
    select: {
      id: true,
      email: true,
      role: true,
      token: true,
      created_at: true,
    },
  });

  res.json({
    invites: rows.map((r) => ({
      id: Number(r.id),
      email: r.email,
      role: r.role,
      token: r.token,
      created_at: r.created_at ? r.created_at.toISOString() : '',
    })),
  });
}

export async function invite(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isAdmin(user) || !user.workspace_id) {
    res.status(403).json({ message: 'Hanya pemilik atau admin yang boleh melakukan ini.' });
    return;
  }

  const email = parseEmail(req.body?.email);
  const role = req.body?.role;
  if (!email) {
    res.status(422).json({ message: 'Email tidak valid.' });
    return;
  }
  if (role !== 'admin' && role !== 'member') {
    res.status(422).json({ message: 'Peran harus admin atau member.' });
    return;
  }

  const limit = await memberLimitError(user.workspace_id, 1, true, email.toLowerCase());
  if (limit) {
    res.status(402).json({ message: limit });
    return;
  }

  const wsId = user.workspace_id!;
  // Akun yang sudah ada boleh diundang (bergabung tanpa kehilangan workspace lainnya), kecuali sudah anggota di sini.
  const existingUser = await prisma.users.findUnique({
    where: { email: email.toLowerCase() },
  });
  if (existingUser && (await membershipOf(prisma, wsId, existingUser.id))) {
    res.status(422).json({ message: 'Orang ini sudah menjadi anggota workspace ini.' });
    return;
  }

  await prisma.invites.deleteMany({
    where: {
      workspace_id: wsId,
      email: email.toLowerCase(),
      accepted_at: null,
    },
  });

  const token = randomString(32);
  await prisma.invites.create({
    data: {
      workspace_id: wsId,
      email: email.toLowerCase(),
      role,
      token,
      invited_by: user.id,
    },
  });

  const ws = await prisma.workspaces.findUnique({ where: { id: wsId } });
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
  const link = `${frontendUrl}/#/gabung/${token}`;
  const wsName = ws?.name || 'Workspace';
  const to = email.toLowerCase();
  const roleLabel = role === 'admin' ? 'Admin' : 'Anggota';
  const emailed = await sendMail(
    to,
    `${user.name} mengundang Anda ke ${wsName} di Rampung`,
    `Halo,\n\n${user.name} mengundang Anda bergabung ke workspace "${wsName}" di Rampung sebagai ${roleLabel}.\n\n${existingUser ? 'Masuk dengan akun Rampung Anda lalu terima undangan' : 'Buat akun'} lewat tautan berikut (khusus untuk ${to}):\n${link}\n\nSalam,\nTim Rampung`,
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

  res.status(201).json({
    token,
    email: email.toLowerCase(),
    role,
    emailed,
  });
}

export async function revokeInvite(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user || !isAdmin(user) || !user.workspace_id) {
    res.status(403).json({ message: 'Hanya pemilik atau admin yang boleh melakukan ini.' });
    return;
  }

  const id = parseId(req.params.id);
  if (id === null) {
    res.status(404).json({ message: 'Undangan tidak ditemukan.' });
    return;
  }
  await prisma.invites.deleteMany({
    where: {
      id,
      workspace_id: user.workspace_id,
    },
  });

  res.json({ ok: true });
}

export async function showInvite(req: AuthRequest, res: Response): Promise<void> {
  const token = String(req.params.token || '');
  const inv = await prisma.invites.findFirst({
    where: { token, accepted_at: null },
  });

  if (!inv) {
    res.status(404).json({ message: 'Undangan tidak valid atau sudah dipakai.' });
    return;
  }

  const ws = await prisma.workspaces.findUnique({
    where: { id: inv.workspace_id },
  });

  const account = await prisma.users.findUnique({ where: { email: inv.email.toLowerCase() }, select: { id: true } });
  res.json({
    email: inv.email,
    role: inv.role,
    workspace_name: ws?.name || 'Workspace',
    // Pemegang tautan adalah orang yang diundang: menentukan apakah ia perlu masuk atau mendaftar.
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
  if (inv.accepted_at && !already) {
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
  // Workspace yang baru diikuti menjadi bawaan saat masuk berikutnya.
  await prisma.users.update({ where: { id: user.id }, data: { workspace_id: inv.workspace_id } });
  const fresh = await prisma.users.findUniqueOrThrow({ where: { id: user.id } });
  res.json({ workspace_id: Number(inv.workspace_id), user: await presentUser(fresh) });
}

// ─── Personal API Tokens ───

export async function tokens(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user) {
    res.status(401).json({ message: 'Sesi tidak valid.' });
    return;
  }

  const rows = await prisma.api_tokens.findMany({
    where: {
      user_id: user.id,
      name: { not: null },
    },
    orderBy: { id: 'desc' },
    select: {
      id: true,
      name: true,
      created_at: true,
      last_used_at: true,
    },
  });

  res.json({
    tokens: rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      created_at: r.created_at ? r.created_at.toISOString() : '',
      last_used_at: r.last_used_at ? r.last_used_at.toISOString() : null,
    })),
  });
}

export async function createToken(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user) {
    res.status(401).json({ message: 'Sesi tidak valid.' });
    return;
  }

  const { name } = req.body;
  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    res.status(422).json({ message: 'Nama token harus diisi.' });
    return;
  }

  const count = await prisma.api_tokens.count({
    where: {
      user_id: user.id,
      name: { not: null },
    },
  });

  if (count >= 10) {
    res.status(422).json({ message: 'Maksimal 10 token API.' });
    return;
  }

  const plain = `rmp_${randomString(40)}`;
  const hash = crypto.createHash('sha256').update(plain).digest('hex');

  await prisma.api_tokens.create({
    data: {
      user_id: user.id,
      name: name.trim().slice(0, 60),
      token_hash: hash,
      last_used_at: new Date(),
    },
  });

  res.status(201).json({ token: plain });
}

export async function deleteToken(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user) {
    res.status(401).json({ message: 'Sesi tidak valid.' });
    return;
  }

  const id = parseId(req.params.id);
  if (id === null) {
    res.status(404).json({ message: 'Token tidak ditemukan.' });
    return;
  }
  await prisma.api_tokens.deleteMany({
    where: {
      id,
      user_id: user.id,
      name: { not: null },
    },
  });

  res.json({ ok: true });
}
