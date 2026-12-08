import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { prisma } from '../db';

/**
 * Tujuan pembayaran paket Rampung, diatur superadmin.
 * Disimpan di payment_settings + payment_bank_accounts (bukan blob JSON).
 * Gambar QRIS disimpan sebagai berkas; API tetap mengembalikan data URL agar UI tidak berubah.
 */
export interface BankAccount {
  id: string;
  bank: string;
  number: string;
  holder: string;
}

export interface PaymentSettings {
  accounts: BankAccount[];
  qrisImage: string | null;
  qrisName: string;
  instructions: string;
  uniqueCode: boolean;
}

export const MAX_ACCOUNTS = 10;
export const QRIS_MAX_BYTES = 1024 * 1024;
const qrisDir = path.join(__dirname, '../../uploads/qris');
fs.mkdirSync(qrisDir, { recursive: true });

export const emptySettings = (): PaymentSettings => ({ accounts: [], qrisImage: null, qrisName: '', instructions: '', uniqueCode: true });

function toDataUrl(file: string | null): string | null {
  if (!file) return null;
  const full = path.join(qrisDir, path.basename(file));
  if (!fs.existsSync(full)) return null;
  const ext = path.extname(full).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`;
}

export async function getPaymentSettings(): Promise<PaymentSettings> {
  const row = await prisma.payment_settings.findUnique({ where: { id: 1 }, include: { accounts: { orderBy: { position: 'asc' } } } });
  if (!row) return emptySettings();
  return {
    accounts: row.accounts.map((a) => ({ id: String(a.id), bank: a.bank_name, number: a.account_number, holder: a.account_holder })),
    qrisImage: toDataUrl(row.qris_image_path),
    qrisName: row.merchant_name,
    instructions: row.instructions ?? '',
    uniqueCode: row.unique_code_enabled,
  };
}

export async function savePaymentSettings(s: PaymentSettings, userId: bigint): Promise<void> {
  let imagePath: string | null = null;
  if (s.qrisImage && s.qrisImage.startsWith('data:')) {
    const match = /^data:([^;]+);base64,(.*)$/s.exec(s.qrisImage);
    if (match) {
      const ext = match[1] === 'image/png' ? '.png' : match[1] === 'image/webp' ? '.webp' : '.jpg';
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length <= QRIS_MAX_BYTES) {
        imagePath = `${crypto.randomBytes(12).toString('hex')}${ext}`;
        fs.writeFileSync(path.join(qrisDir, imagePath), buffer);
      }
    }
  } else if (s.qrisImage) {
    imagePath = path.basename(s.qrisImage);
  }

  const existing = await prisma.payment_settings.findUnique({ where: { id: 1 }, select: { qris_image_path: true } });
  await prisma.payment_settings.upsert({
    where: { id: 1 },
    create: {
      id: 1, qris_image_path: imagePath, merchant_name: s.qrisName, instructions: s.instructions,
      unique_code_enabled: s.uniqueCode, updated_by: userId,
    },
    update: {
      qris_image_path: imagePath ?? undefined, merchant_name: s.qrisName, instructions: s.instructions,
      unique_code_enabled: s.uniqueCode, updated_by: userId,
    },
  });
  if (existing?.qris_image_path && existing.qris_image_path !== imagePath) {
    fs.rmSync(path.join(qrisDir, path.basename(existing.qris_image_path)), { force: true });
  }

  await prisma.payment_bank_accounts.deleteMany({ where: { payment_settings_id: 1 } });
  for (const [i, a] of s.accounts.entries()) {
    // id lama dipertahankan supaya klien tidak bingung, tetapi kunci utama tetap autoincrement.
    await prisma.payment_bank_accounts.create({
      data: {
        payment_settings_id: 1, bank_name: a.bank, account_number: a.number,
        account_holder: a.holder, position: i,
      },
    });
  }
}

export const isPaymentConfigured = (s: PaymentSettings) => !!s.qrisImage || s.accounts.length > 0;

/** Bagian yang aman ditampilkan ke pembeli. */
export const publicPaymentInfo = (s: PaymentSettings) => ({
  qrisImage: s.qrisImage,
  qrisName: s.qrisName,
  accounts: s.accounts,
  instructions: s.instructions,
});

const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

export function parseSettingsInput(body: unknown, current: PaymentSettings): { error: string } | { value: PaymentSettings } {
  const b = (body ?? {}) as Record<string, unknown>;
  const rawAccounts = b.accounts;
  if (!Array.isArray(rawAccounts)) return { error: 'Daftar rekening tidak valid.' };
  if (rawAccounts.length > MAX_ACCOUNTS) return { error: `Maksimal ${MAX_ACCOUNTS} rekening.` };

  const accounts: BankAccount[] = [];
  for (const [i, raw] of rawAccounts.entries()) {
    const a = (raw ?? {}) as Record<string, unknown>;
    const bank = clean(a.bank, 60);
    const number = clean(a.number, 40);
    const holder = clean(a.holder, 100);
    if (!bank || !number || !holder) return { error: `Rekening ke-${i + 1}: bank, nomor, dan nama pemilik wajib diisi.` };
    if (!/^[0-9][0-9 .-]{3,38}[0-9]$/.test(number)) return { error: `Rekening ke-${i + 1}: nomor rekening hanya boleh berisi angka (4–40 karakter).` };
    accounts.push({ id: clean(a.id, 32) || `acc${Date.now().toString(36)}${i}`, bank, number, holder });
  }
  return {
    value: {
      accounts,
      qrisImage: current.qrisImage,
      qrisName: clean(b.qrisName, 100),
      instructions: typeof b.instructions === 'string' ? b.instructions.replace(/\r/g, '').trim().slice(0, 600) : '',
      uniqueCode: b.uniqueCode !== false,
    },
  };
}

/** Pastikan berkas benar-benar gambar (bukan hanya ekstensinya) dan kembalikan tipe MIME. */
export function sniffImage(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length > 12 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Bukti transfer boleh gambar atau PDF. */
export function sniffProof(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf' | null {
  if (buf.length > 5 && buf.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  return sniffImage(buf);
}
