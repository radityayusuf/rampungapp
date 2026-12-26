import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { isStr, parseId } from '../validation';
import { requirePlan } from '../services/workspacePlan';
import { logIntegration } from '../services/integrationLog';
import { hasPermission } from '../services/authz';

const deny = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin mengelola webhook.' });
const denyRead = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin melihat integrasi.' });

/** Tolak alamat lokal/privat agar server tidak dipakai memindai jaringan internal (SSRF). */
function safeUrl(raw: unknown): string | null {
  if (!isStr(raw)) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (raw.length > 500) return null;
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return null;
  if (host === '::1' || host === '[::1]' || host === '0.0.0.0') return null;
  // IPv4 privat & loopback.
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)) return null;
  }
  return u.toString();
}

const shapeEndpoint = (r: any) => ({
  id: String(r.id),
  url: r.url,
  secret: r.secret ? '••••' + String(r.secret).slice(-4) : '',
  isActive: r.is_active,
  createdAt: r.created_at,
});

export async function list(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(400).json({ message: 'Workspace tidak ditemukan.' }); return; }
  if (!hasPermission(req.user, 'integrasi.view')) return void denyRead(res);
  const rows = await prisma.webhook_endpoints.findMany({ where: { workspace_id: wsId }, orderBy: { id: 'desc' } });
  res.json({ endpoints: rows.map(shapeEndpoint) });
}

export async function create(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'integrasi.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  if (!(await requirePlan(res, wsId, 'bisnis', 'Webhook integrasi'))) return;

  const url = safeUrl(req.body?.url);
  if (!url) { res.status(422).json({ message: 'URL webhook tidak valid. Gunakan alamat http(s) publik, bukan alamat lokal.' }); return; }
  const secret = isStr(req.body?.secret) ? req.body.secret.trim().slice(0, 255) || null : null;

  const row = await prisma.webhook_endpoints.create({ data: { workspace_id: wsId, url, secret, created_by: req.user!.id } });
  res.status(201).json({ endpoint: shapeEndpoint(row) });
}

export async function update(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'integrasi.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Webhook tidak ditemukan.' }); return; }
  const row = await prisma.webhook_endpoints.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Webhook tidak ditemukan.' }); return; }

  const data: any = {};
  if (req.body?.url !== undefined) {
    const url = safeUrl(req.body.url);
    if (!url) { res.status(422).json({ message: 'URL webhook tidak valid.' }); return; }
    data.url = url;
  }
  if (req.body?.secret !== undefined) data.secret = isStr(req.body.secret) ? req.body.secret.trim().slice(0, 255) || null : null;
  if (req.body?.isActive !== undefined) data.is_active = req.body.isActive !== false;

  const updated = await prisma.webhook_endpoints.update({ where: { id: row.id }, data });
  res.json({ endpoint: shapeEndpoint(updated) });
}

export async function remove(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'integrasi.manage')) return void deny(res);
  const wsId = req.user!.workspace_id!;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Webhook tidak ditemukan.' }); return; }
  const row = await prisma.webhook_endpoints.findFirst({ where: { id, workspace_id: wsId } });
  if (!row) { res.status(404).json({ message: 'Webhook tidak ditemukan.' }); return; }
  await prisma.webhook_endpoints.delete({ where: { id: row.id } });
  res.json({ ok: true });
}

export async function deliveries(req: AuthRequest, res: Response): Promise<void> {
  const wsId = req.user?.workspace_id;
  if (!wsId) { res.status(400).json({ message: 'Workspace tidak ditemukan.' }); return; }
  if (!hasPermission(req.user, 'integrasi.view')) return void denyRead(res);
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Webhook tidak ditemukan.' }); return; }
  const endpoint = await prisma.webhook_endpoints.findFirst({ where: { id, workspace_id: wsId } });
  if (!endpoint) { res.status(404).json({ message: 'Webhook tidak ditemukan.' }); return; }
  const rows = await prisma.webhook_deliveries.findMany({ where: { endpoint_id: id }, orderBy: { id: 'desc' }, take: 25 });
  res.json({
    deliveries: rows.map((d) => ({
      id: String(d.id),
      responseStatus: d.response_status,
      sentAt: d.sent_at,
      payload: (() => { try { return JSON.parse(d.payload_json); } catch { return d.payload_json; } })(),
    })),
  });
}

/** Kirim payload uji ke endpoint tersimpan dan catat hasilnya. */
export async function test(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'integrasi.send')) {
    res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin mengirim webhook.' });
    return;
  }
  const wsId = req.user!.workspace_id!;
  if (!(await requirePlan(res, wsId, 'bisnis', 'Webhook integrasi'))) return;
  const id = parseId(req.params.id);
  if (!id) { res.status(404).json({ message: 'Webhook tidak ditemukan.' }); return; }
  const endpoint = await prisma.webhook_endpoints.findFirst({ where: { id, workspace_id: wsId } });
  if (!endpoint) { res.status(404).json({ message: 'Webhook tidak ditemukan.' }); return; }
  if (!endpoint.is_active) { res.status(409).json({ message: 'Webhook sedang nonaktif. Aktifkan dulu untuk mengirim uji.' }); return; }

  const payload = {
    event: 'test',
    workspace: String(wsId),
    message: 'Payload uji dari Rampung.',
    sentAt: new Date().toISOString(),
  };
  const body = JSON.stringify(payload);

  let status: number | null = null;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'User-Agent': 'Rampung-Webhook/1.0' };
    if (endpoint.secret) headers['X-Rampung-Signature'] = endpoint.secret;
    const r = await fetch(endpoint.url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(8000) });
    status = r.status;
  } catch {
    status = null;
  }

  await prisma.webhook_deliveries.create({
    data: { endpoint_id: endpoint.id, payload_json: body, response_status: status, sent_at: new Date() },
  });
  await logIntegration(wsId, 'webhook', status && status >= 200 && status < 300 ? 'ok' : 'error', status ? `Uji webhook dibalas HTTP ${status}.` : 'Uji webhook gagal dihubungi.');

  if (status === null) { res.status(502).json({ message: 'Tidak dapat menghubungi URL webhook.', responseStatus: null }); return; }
  if (status < 200 || status >= 300) { res.status(502).json({ message: `Endpoint menolak payload (HTTP ${status}).`, responseStatus: status }); return; }
  res.json({ status: 'sent', responseStatus: status });
}
