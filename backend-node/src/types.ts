import { Request } from 'express';

/** Key peran workspace (role bawaan atau kustom). Tidak ada lagi peran 'superadmin' di workspace. */
export type UserRole = string;

/**
 * Identitas request. `workspace_id`, `role`, dan `permissions` TIDAK ada di tabel users:
 * semuanya diturunkan dari workspace_members → roles oleh middleware autentikasi.
 */
export interface AuthenticatedUser {
  id: bigint;
  name: string;
  email: string;
  email_verified_at: Date | null;
  /** Administrator platform (dari platform_admins), terpisah dari peran workspace. */
  is_superadmin: boolean;
  default_workspace_id?: bigint | null;
  workspace_id: bigint;
  /** Key peran workspace (mis. owner, admin, member, finance, viewer, atau slug kustom). */
  role: string;
  role_id?: bigint | null;
  role_name?: string;
  /** Daftar kode izin efektif pada workspace aktif. */
  permissions: string[];
  /** true = keanggotaan berasal dari undangan proyek; hanya melihat proyek yang ditugaskan. */
  project_scoped?: boolean;
  workspace?: { id: bigint; name: string; rev: bigint } | null;
  [key: string]: unknown;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  tokenHash?: string;
}
