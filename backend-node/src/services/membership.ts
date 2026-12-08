import { prisma } from '../db';

/** Satu akun = satu workspace aktif. Prioritas: owner → admin → member (paling awal bergabung). */
export async function primaryMembership(userId: bigint): Promise<{ workspace_id: bigint; role: string } | null> {
  const rows = await prisma.workspace_members.findMany({
    where: { user_id: userId },
    orderBy: [{ id: 'asc' }],
    select: { workspace_id: true, role: true },
  });
  if (!rows.length) return null;
  const rank = (r: string) => (r === 'owner' ? 0 : r === 'admin' ? 1 : 2);
  const chosen = [...rows].sort((a, b) => rank(a.role) - rank(b.role))[0];
  return { workspace_id: chosen.workspace_id, role: chosen.role };
}
