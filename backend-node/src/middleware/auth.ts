import { Response, NextFunction } from 'express';
import crypto from 'crypto';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { parseId } from '../validation';
import { defaultMembership, membershipOf } from '../services/membership';
import { resolveMemberAccess } from '../services/authz';
import { bootstrapPlatformAdmin, isBootstrapEmail, isPlatformAdmin } from '../superadmin';

export const IDLE_DAYS = 30;

export async function authMiddleware(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Sesi tidak valid. Silakan masuk lagi.' });
    return;
  }

  const token = authHeader.substring(7).trim();
  if (!token) {
    res.status(401).json({ message: 'Sesi tidak valid. Silakan masuk lagi.' });
    return;
  }

  const hash = crypto.createHash('sha256').update(token).digest('hex');

  try {
    const row = await prisma.api_tokens.findUnique({
      where: { token_hash: hash },
    });

    if (!row) {
      res.status(401).json({ message: 'Sesi tidak valid. Silakan masuk lagi.' });
      return;
    }

    const now = new Date();

    // Check expiration for device session tokens (name is null)
    if (row.name === null) {
      const last = row.last_used_at || row.created_at || now;
      const daysDiff = (now.getTime() - new Date(last).getTime()) / (1000 * 60 * 60 * 24);
      if (daysDiff > IDLE_DAYS) {
        await prisma.api_tokens.delete({ where: { id: row.id } });
        res.status(401).json({ message: 'Sesi tidak valid. Silakan masuk lagi.' });
        return;
      }
    }

    const user = await prisma.users.findUnique({
      where: { id: row.user_id },
    });

    if (!user) {
      res.status(401).json({ message: 'Sesi tidak valid. Silakan masuk lagi.' });
      return;
    }

    // Workspace dipilih per permintaan (tiap tab bisa membuka workspace berbeda); tanpa header = workspace bawaan.
    const header = req.headers['x-workspace-id'];
    let membership: { workspace_id: bigint; role: string; role_id: bigint | null; project_scoped: boolean } | null;
    if (header !== undefined) {
      const wsId = parseId(Array.isArray(header) ? header[0] : header);
      membership = wsId === null ? null : await membershipOf(prisma, wsId, user.id);
      if (!membership) {
        res.status(403).json({ code: 'NO_WORKSPACE', message: 'Anda bukan anggota workspace ini lagi.' });
        return;
      }
    } else {
      membership = await defaultMembership(user);
      if (!membership) {
        res.status(403).json({ code: 'NO_WORKSPACE', message: 'Akun ini belum tergabung di workspace mana pun.' });
        return;
      }
    }

    // Throttle last_used_at update to every 5 minutes
    if (!row.last_used_at || (now.getTime() - new Date(row.last_used_at).getTime()) > 5 * 60 * 1000) {
      await prisma.api_tokens.update({
        where: { id: row.id },
        data: { last_used_at: now },
      });
    }

    const workspace = await prisma.workspaces.findUnique({
      where: { id: membership.workspace_id },
      select: { id: true, name: true, rev: true },
    });

    // Bootstrap superadmin dari SUPERADMIN_EMAILS (hanya bila belum pernah punya baris platform_admins).
    if (isBootstrapEmail(user.email, user.email_verified_at)) {
      await bootstrapPlatformAdmin(user).catch(() => undefined);
    }
    const [access, isSuper] = await Promise.all([
      resolveMemberAccess(membership),
      isPlatformAdmin(user.id),
    ]);

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      email_verified_at: user.email_verified_at,
      is_superadmin: isSuper,
      default_workspace_id: user.default_workspace_id,
      workspace_id: membership.workspace_id,
      role: access.key,
      role_id: access.roleId,
      role_name: access.name,
      permissions: access.permissions,
      project_scoped: membership.project_scoped === true,
      workspace,
    };
    req.tokenHash = hash;

    next();
  } catch (err) {
    console.error('Auth error:', err);
    res.status(500).json({ message: 'Terjadi kesalahan pada server auth.' });
  }
}
