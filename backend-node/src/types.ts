import { Request } from 'express';
import { users, workspaces } from '@prisma/client';

export type UserRole = 'owner' | 'admin' | 'member';

/**
 * Pengguna pada permintaan terotentikasi. workspace_id = workspace aktif permintaan ini (header X-Workspace-Id
 * atau bawaan akun), role = peran di workspace itu, platform_role = peran platform asli (users.role).
 */
export interface AuthenticatedUser extends users {
  workspace?: workspaces | null;
  platform_role: string;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  tokenHash?: string;
}
