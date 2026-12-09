import { Request } from 'express';

export type UserRole = 'owner' | 'admin' | 'member' | 'superadmin';

/**
 * Identitas request. `workspace_id` dan `role` TIDAK ada di tabel users: keduanya
 * diturunkan dari workspace_members oleh middleware autentikasi.
 */
export interface AuthenticatedUser {
  id: bigint;
  name: string;
  email: string;
  email_verified_at: Date | null;
  is_superadmin: boolean;
  default_workspace_id?: bigint | null;
  workspace_id: bigint;
  role: string;
  workspace?: { id: bigint; name: string; rev: bigint } | null;
  [key: string]: unknown;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  tokenHash?: string;
}
