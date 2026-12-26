/**
 * Jejak audit server-side. Hanya ditulis oleh server (tidak pernah dari koleksi /sync).
 * `audit_events` berbeda dari `audit_logs` (feed aktivitas UI yang berasal dari klien).
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';

type Db = Prisma.TransactionClient | typeof prisma;

export interface AuditInput {
  workspaceId?: bigint | number | null;
  actorId?: bigint | number | null;
  action: string;
  targetType?: string | null;
  targetId?: string | number | bigint | null;
  meta?: Record<string, unknown> | null;
  ip?: string | null;
}

export async function recordAudit(input: AuditInput, db: Db = prisma): Promise<void> {
  try {
    await db.audit_events.create({
      data: {
        workspace_id: input.workspaceId == null ? null : BigInt(input.workspaceId),
        actor_id: input.actorId == null ? null : BigInt(input.actorId),
        action: input.action,
        target_type: input.targetType ?? null,
        target_id: input.targetId == null ? null : String(input.targetId),
        meta_json: input.meta ? JSON.stringify(input.meta) : null,
        ip: input.ip ?? null,
      },
    });
  } catch (err) {
    // Audit tidak boleh membatalkan aksi utama, tetapi tetap dilaporkan ke log server.
    console.error('Gagal mencatat audit event:', err);
  }
}

export function clientIp(req: { headers?: Record<string, unknown>; ip?: string } | null | undefined): string | null {
  if (!req) return null;
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim().slice(0, 64);
  return (req.ip ?? null)?.slice(0, 64) ?? null;
}
