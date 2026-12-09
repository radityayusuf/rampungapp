import rateLimit, { MemoryStore } from 'express-rate-limit';

const perMinute = () => Math.max(1, parseInt(process.env.AUTH_THROTTLE || '10', 10));

const tooMany = { message: 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.' };
const stores: MemoryStore[] = [];
const createStore = () => {
  const s = new MemoryStore();
  stores.push(s);
  return s;
};

/** Khusus lingkungan tes: kosongkan pencacah rate limiter saat database di-reset. */
export async function resetRateLimiters(): Promise<void> {
  await Promise.all(stores.map((s) => s.resetAll()));
}

/** Batas per IP untuk semua endpoint autentikasi publik (login, daftar, lupa/reset sandi, Google). */
export const authIpLimiter = rateLimit({
  windowMs: 60_000,
  limit: perMinute,
  store: createStore(),
  standardHeaders: true,
  legacyHeaders: false,
  message: tooMany,
});

/** Batas per akun: 5 percobaan login GAGAL per menit per email, agar sandi tidak bisa ditebak dari banyak IP. */
export const loginAccountLimiter = rateLimit({
  windowMs: 60_000,
  limit: 5,
  skipSuccessfulRequests: true,
  store: createStore(),
  standardHeaders: true,
  legacyHeaders: false,
  message: tooMany,
  keyGenerator: (req) => `login:${String(req.body?.email ?? '').toLowerCase().trim() || req.ip}`,
});

/** Batas untuk endpoint publik baca (portal, info undangan). */
export const publicReadLimiter = rateLimit({ windowMs: 60_000, limit: 60, store: createStore(), standardHeaders: true, legacyHeaders: false, message: tooMany });

const userKey = (req: unknown) => `u:${String((req as { user?: { id?: bigint | number } }).user?.id ?? 'anon')}`;

/** Pembatas per pengguna terautentikasi (bukan per IP): menjaga kuota pesan WhatsApp, panggilan AI, dan webhook. */
export const userLimiter = (limit: number, windowMs = 60_000) =>
  rateLimit({ windowMs, limit, store: createStore(), standardHeaders: true, legacyHeaders: false, message: tooMany, keyGenerator: userKey });

/** Webhook masuk dari penyedia pembayaran (per IP, longgar). */
