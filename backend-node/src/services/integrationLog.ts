import { prisma } from '../db';

/**
 * Catat aktivitas integrasi untuk ditampilkan di UI. Kegagalan pencatatan tidak boleh
 * menggagalkan operasi utama, jadi semua galat ditelan.
 */
export async function logIntegration(workspaceId: bigint, provider: string, status: string, message?: string): Promise<void> {
  try {
    const clean = (v: string, max: number) => v.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max);
    await prisma.integration_logs.create({
      data: {
        workspace_id: workspaceId,
        provider: clean(provider, 40),
        status: clean(status, 40),
        message: message ? clean(message, 1000) : null,
      },
    });
  } catch {
    /* pencatatan log bersifat best-effort */
  }
}
