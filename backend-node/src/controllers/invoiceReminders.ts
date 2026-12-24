import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../types';
import { parseId } from '../validation';
import { emailLayout, escapeHtml, sendMail } from '../mail';
import { hasPermission } from '../services/authz';

const deny = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin mengirim pengingat.' });
const denyRead = (res: Response) => res.status(403).json({ message: 'Akses ditolak: Anda tidak memiliki izin melihat pengingat.' });

const shape = (r: any) => ({ id: String(r.id), sentAt: r.sent_at, channel: r.channel });

async function invoiceOf(req: AuthRequest) {
  const wsId = req.user?.workspace_id;
  const raw = String(req.params.id ?? '');
  if (!wsId || !raw) return null;
  const include = { client: { select: { company_name: true, email: true } }, workspace: { select: { name: true } } } as const;
  const id = parseId(raw);
  return id
    ? prisma.invoices.findFirst({ where: { id, workspace_id: wsId, deleted_at: null }, include })
    : prisma.invoices.findFirst({ where: { rid: raw.slice(0, 100), workspace_id: wsId, deleted_at: null }, include });
}

export async function list(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'keuangan.view')) return void denyRead(res);
  const inv = await invoiceOf(req);
  if (!inv) { res.status(404).json({ message: 'Invoice tidak ditemukan.' }); return; }
  const rows = await prisma.invoice_reminders.findMany({ where: { invoice_id: inv.id }, orderBy: { id: 'desc' } });
  res.json({ reminders: rows.map(shape) });
}

/** Kirim pengingat tagihan lewat email ke klien lalu catat di riwayat. */
export async function send(req: AuthRequest, res: Response): Promise<void> {
  if (!hasPermission(req.user, 'keuangan.manage')) return void deny(res);
  const inv = await invoiceOf(req);
  if (!inv) { res.status(404).json({ message: 'Invoice tidak ditemukan.' }); return; }
  if (inv.status === 'paid') { res.status(409).json({ message: 'Invoice ini sudah lunas.' }); return; }
  if (inv.status === 'void') { res.status(409).json({ message: 'Invoice ini dibatalkan.' }); return; }
  const to = inv.client?.email;
  if (!to) { res.status(422).json({ message: 'Klien invoice ini belum punya alamat email.' }); return; }
  if (!process.env.SMTP_HOST) { res.status(503).json({ message: 'Email belum dikonfigurasi di server (SMTP_HOST kosong).' }); return; }

  const rupiah = (n: unknown) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(n));
  const company = escapeHtml(inv.workspace.name);
  const client = escapeHtml(inv.client?.company_name ?? 'Bapak/Ibu');
  const number = escapeHtml(inv.number);
  const due = escapeHtml(inv.due_date);
  const total = rupiah(inv.total);

  const text = `Halo ${inv.client?.company_name ?? 'Bapak/Ibu'},\n\nKami mengingatkan invoice ${inv.number} sebesar ${total} yang jatuh tempo pada ${inv.due_date}. Mohon segera diselesaikan.\n\nTerima kasih,\n${inv.workspace.name}`;
  const html = emailLayout({
    preheader: `Pengingat invoice ${number}`,
    title: 'Pengingat tagihan',
    bodyHtml: `<p style="margin:0 0 12px;">Halo ${client},</p><p style="margin:0 0 12px;">Kami mengingatkan invoice <b>${number}</b> sebesar <b>${escapeHtml(total)}</b> yang jatuh tempo pada <b>${due}</b>.</p><p style="margin:0;">Mohon segera diselesaikan. Terima kasih.</p>`,
    buttonText: 'Buka portal Rampung',
    buttonUrl: `${process.env.APP_URL || 'https://rampung.id'}`,
    footnote: `Email ini dikirim oleh ${company} melalui Rampung.`,
  });

  const ok = await sendMail(to, `Pengingat invoice ${inv.number} · ${inv.workspace.name}`, text, html);
  if (!ok) { res.status(502).json({ message: 'Email gagal dikirim. Periksa konfigurasi SMTP.' }); return; }

  const row = await prisma.invoice_reminders.create({ data: { invoice_id: inv.id, sent_at: new Date(), channel: 'email' } });
  res.status(201).json({ reminder: shape(row), to, message: 'Pengingat terkirim.' });
}
