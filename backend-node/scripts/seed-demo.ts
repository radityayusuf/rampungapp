/**
 * Seed DATA DEMO lengkap dan idempoten untuk workspace "Studio Nusa Digital".
 *
 *   npm run db:seed:demo
 *
 * Script ini hanya menyentuh workspace dengan slug `studio-nusa-digital` beserta
 * empat akun demo (demo@, sari@, budi@, rina@rampung.id). Workspace lain tidak diubah.
 * Aman dijalankan berulang: record dicari berdasarkan `rid` lalu diperbarui/dibuat.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db';
import { ensureDefaults, planIdFor } from '../src/services/catalog';
import { ensureWorkspaceRoles } from '../src/services/authz';

const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'RampungDemo2026!';
const WORKSPACE_SLUG = 'studio-nusa-digital';

/* ---------------- Tanggal relatif (zona Asia/Jakarta) ---------------- */
function todayISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function addDaysISO(base: string, days: number): string {
  const [y, m, d] = base.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const TODAY = todayISO();
const rel = (days: number) => addDaysISO(TODAY, days);
const at = (iso: string, hour = 10) => new Date(`${iso}T${String(hour).padStart(2, '0')}:00:00+07:00`);

/* ---------------- Akun demo ---------------- */
type UserKey = 'demo' | 'sari' | 'budi' | 'rina';
const DEMO_USERS: Array<{
  key: UserKey; name: string; email: string; title: string; color: string;
  workspaceRole: 'owner' | 'admin' | 'member';
}> = [
  { key: 'demo', name: 'Demo Rampung', email: 'demo@rampung.id', title: 'Pemilik Studio', color: '#B4530B', workspaceRole: 'owner' },
  { key: 'sari', name: 'Sari Wulandari', email: 'sari@rampung.id', title: 'Manajer Produk', color: '#0B7A6B', workspaceRole: 'admin' },
  { key: 'budi', name: 'Budi Santoso', email: 'budi@rampung.id', title: 'Pengembang Senior', color: '#1D5FA8', workspaceRole: 'member' },
  { key: 'rina', name: 'Rina Kartika', email: 'rina@rampung.id', title: 'Anggota Tim', color: '#6B46C1', workspaceRole: 'member' },
];

/* ---------------- Definisi proyek ---------------- */
type ProjectKey = 'nusapos' | 'portalwarga';

const PROJECTS: Array<{
  key: ProjectKey; rid: string; name: string; shortName: string; ticketKey: string;
  description: string; startOffset: number; dueOffset: number; budget: number;
  docs: string; swimlane: 'assignee' | 'priority'; wipLimits: Record<string, number> | null;
  viewConfig: Record<string, unknown>;
}> = [
  {
    key: 'nusapos',
    rid: 'p-nusapos',
    name: 'NusaPOS — Aplikasi Kasir UMKM',
    shortName: 'NusaPOS',
    ticketKey: 'NPOS',
    description: 'Aplikasi kasir (POS) untuk warung dan UMKM: transaksi, QRIS, stok multi-outlet, dan laporan penjualan.',
    startOffset: -60,
    dueOffset: 45,
    budget: 85000000,
    docs: '# NusaPOS\n\nAplikasi kasir untuk warung dan UMKM.\n\n- **Sprint aktif:** Sprint 2 — Multi-outlet\n- **Rilis berikutnya:** v1.1 — QRIS & Struk Digital\n- **Fokus:** sinkronisasi stok antar outlet dan struk digital.\n',
    swimlane: 'assignee',
    wipLimits: { in_progress: 4, review: 3 },
    viewConfig: { savedFilterId: 'sf-np-sprint-aktif', sprintScope: 'active' },
  },
  {
    key: 'portalwarga',
    rid: 'p-portalwarga',
    name: 'Portal Warga — Layanan Kelurahan Digital',
    shortName: 'Portal Warga',
    ticketKey: 'PWG',
    description: 'Portal layanan kelurahan digital: profil wilayah, pengajuan surat, pengaduan warga, dan pengumuman.',
    startOffset: -50,
    dueOffset: 60,
    budget: 47500000,
    docs: '# Portal Warga\n\nLayanan kelurahan digital untuk warga.\n\n- **Sprint aktif:** Sprint 2 — Pengaduan Cepat\n- **Fokus:** formulir pengaduan dengan foto dan pelacakan status.\n',
    swimlane: 'priority',
    wipLimits: null,
    viewConfig: { savedFilterId: 'sf-pwg-pengaduan', sprintScope: 'active', epicFilter: 't-pwg-epic-pengaduan' },
  },
];

/* ---------------- Sprint ---------------- */
const SPRINTS: Array<{
  rid: string; project: ProjectKey; name: string; goal: string;
  startOffset: number; endOffset: number; status: 'planned' | 'active' | 'completed';
}> = [
  { rid: 'sp-np-0', project: 'nusapos', name: 'Sprint 0 — Fondasi', goal: 'Menyiapkan fondasi aplikasi kasir dan validasi alur warung.', startOffset: -42, endOffset: -29, status: 'completed' },
  { rid: 'sp-np-1', project: 'nusapos', name: 'Sprint 1 — Kasir & QRIS', goal: 'Menyelesaikan transaksi inti dan integrasi QRIS pertama.', startOffset: -28, endOffset: -15, status: 'completed' },
  { rid: 'sp-np-2', project: 'nusapos', name: 'Sprint 2 — Multi-outlet', goal: 'Struk digital dan sinkronisasi stok antar outlet.', startOffset: -7, endOffset: 7, status: 'active' },
  { rid: 'sp-np-3', project: 'nusapos', name: 'Sprint 3 — Laporan & Analitik', goal: 'Dasbor laporan penjualan dan ekspor.', startOffset: 8, endOffset: 22, status: 'planned' },
  { rid: 'sp-pwg-1', project: 'portalwarga', name: 'Sprint 1 — Layanan Dasar', goal: 'Meluncurkan halaman dan formulir layanan dasar.', startOffset: -35, endOffset: -21, status: 'completed' },
  { rid: 'sp-pwg-2', project: 'portalwarga', name: 'Sprint 2 — Pengaduan Cepat', goal: 'Pengaduan cepat dengan foto dan pelacakan status.', startOffset: -5, endOffset: 9, status: 'active' },
  { rid: 'sp-pwg-3', project: 'portalwarga', name: 'Sprint 3 — Integrasi WhatsApp', goal: 'Integrasi WhatsApp dan preferensi notifikasi.', startOffset: 10, endOffset: 24, status: 'planned' },
];

/* ---------------- Komponen ---------------- */
const COMPONENTS: Array<{
  rid: string; project: ProjectKey; name: string; description: string; lead: UserKey | '';
}> = [
  { rid: 'cmp-np-kasir', project: 'nusapos', name: 'Modul Kasir', description: 'Layar transaksi, keranjang belanja, dan pengaturan outlet.', lead: 'budi' },
  { rid: 'cmp-np-qris', project: 'nusapos', name: 'Pembayaran & QRIS', description: 'Integrasi pembayaran QRIS, diskon, dan struk digital.', lead: 'sari' },
  { rid: 'cmp-np-stok', project: 'nusapos', name: 'Inventaris & Stok', description: 'Manajemen produk, stok, dan sinkronisasi antar outlet.', lead: 'budi' },
  { rid: 'cmp-pwg-layanan', project: 'portalwarga', name: 'Layanan Warga', description: 'Halaman profil, surat mandiri, dan pengaduan warga.', lead: 'sari' },
  { rid: 'cmp-pwg-notif', project: 'portalwarga', name: 'Notifikasi & Pengumuman', description: 'Notifikasi status layanan dan pengumuman kelurahan.', lead: 'budi' },
];

/* ---------------- Versi / rilis ---------------- */
const VERSIONS: Array<{
  rid: string; project: ProjectKey; name: string; description: string;
  status: 'unreleased' | 'released' | 'archived'; startOffset: number; releaseOffset: number;
}> = [
  { rid: 'ver-np-09', project: 'nusapos', name: 'v0.9 — Prototipe Internal', description: 'Prototipe awal untuk validasi alur kasir.', status: 'archived', startOffset: -80, releaseOffset: -60 },
  { rid: 'ver-np-10', project: 'nusapos', name: 'v1.0 — Rilis Perdana', description: 'Rilis pertama dengan transaksi penjualan dan QRIS statis.', status: 'released', startOffset: -60, releaseOffset: -15 },
  { rid: 'ver-np-11', project: 'nusapos', name: 'v1.1 — QRIS & Struk Digital', description: 'Penyempurnaan QRIS, diskon, dan struk digital via WhatsApp.', status: 'unreleased', startOffset: -14, releaseOffset: 8 },
  { rid: 'ver-np-12', project: 'nusapos', name: 'v1.2 — Multi-outlet', description: 'Sinkronisasi stok dan laporan untuk banyak outlet.', status: 'unreleased', startOffset: 9, releaseOffset: 30 },
  { rid: 'ver-pwg-08', project: 'portalwarga', name: 'v0.8 — Uji Coba Kelurahan', description: 'Uji coba internal bersama perangkat kelurahan.', status: 'archived', startOffset: -70, releaseOffset: -48 },
  { rid: 'ver-pwg-10', project: 'portalwarga', name: 'v1.0 — Peluncuran Lingkungan', description: 'Peluncuran layanan dasar untuk lingkungan percontohan.', status: 'released', startOffset: -50, releaseOffset: -12 },
  { rid: 'ver-pwg-11', project: 'portalwarga', name: 'v1.1 — Pengaduan Cepat', description: 'Formulir pengaduan dengan foto, peta, dan riwayat laporan.', status: 'unreleased', startOffset: -7, releaseOffset: 12 },
];

/* ---------------- Tugas (epic lebih dulu agar referensi induk tersedia) ---------------- */
type SeedTask = {
  rid: string; project: ProjectKey; num: number; title: string; description: string;
  type: 'task' | 'story' | 'bug' | 'epic'; status: 'todo' | 'in_progress' | 'review' | 'done';
  priority: 'low' | 'medium' | 'high'; assignee: UserKey | '';
  epic?: string; sprint?: string; component?: string; version?: string;
  points?: number; dueOffset?: number; completedOffset?: number; label: string;
};

const TASKS: SeedTask[] = [
  /* ---- Epic NusaPOS ---- */
  {
    rid: 't-np-epic-kasir', project: 'nusapos', num: 20, title: 'Epic: Kasir Modern',
    description: 'Membangun pengalaman kasir modern yang cepat, andal, dan mudah dipakai pemilik warung.',
    type: 'epic', status: 'in_progress', priority: 'high', assignee: 'sari',
    sprint: 'sp-np-2', component: 'cmp-np-kasir', version: 'ver-np-11', points: 13, dueOffset: 12, label: 'Epic',
  },
  {
    rid: 't-np-epic-qris', project: 'nusapos', num: 21, title: 'Epic: Pembayaran QRIS',
    description: 'Integrasi QRIS, perhitungan diskon, dan struk digital untuk pembayaran tanpa uang tunai.',
    type: 'epic', status: 'in_progress', priority: 'high', assignee: 'budi',
    epic: 't-np-epic-kasir', sprint: 'sp-np-2', component: 'cmp-np-qris', version: 'ver-np-11', points: 8, dueOffset: 4, label: 'Epic',
  },
  {
    rid: 't-np-epic-stok', project: 'nusapos', num: 22, title: 'Epic: Inventaris Multi-outlet',
    description: 'Mengelola produk dan stok untuk beberapa outlet dalam satu akun.',
    type: 'epic', status: 'todo', priority: 'medium', assignee: 'budi',
    epic: 't-np-epic-kasir', sprint: 'sp-np-2', component: 'cmp-np-stok', version: 'ver-np-12', points: 13, dueOffset: 18, label: 'Epic',
  },
  {
    rid: 't-np-epic-sinkron', project: 'nusapos', num: 23, title: 'Epic: Sinkronisasi Stok',
    description: 'Sinkronisasi stok antar outlet secara real-time dan tahan terhadap koneksi tidak stabil.',
    type: 'epic', status: 'todo', priority: 'medium', assignee: 'budi',
    epic: 't-np-epic-stok', sprint: 'sp-np-3', component: 'cmp-np-stok', version: 'ver-np-12', points: 8, dueOffset: 24, label: 'Epic',
  },
  {
    rid: 't-np-epic-laporan', project: 'nusapos', num: 24, title: 'Epic: Laporan & Analitik',
    description: 'Dasbor dan ekspor laporan penjualan untuk membantu pemilik mengambil keputusan.',
    type: 'epic', status: 'todo', priority: 'medium', assignee: 'sari',
    sprint: 'sp-np-3', version: 'ver-np-12', points: 13, dueOffset: 28, label: 'Epic',
  },

  /* ---- Epic Portal Warga ---- */
  {
    rid: 't-pwg-epic-layanan', project: 'portalwarga', num: 19, title: 'Epic: Layanan Warga Digital',
    description: 'Mentransformasi layanan kelurahan menjadi layanan digital yang mudah diakses warga.',
    type: 'epic', status: 'in_progress', priority: 'high', assignee: 'sari',
    sprint: 'sp-pwg-2', component: 'cmp-pwg-layanan', version: 'ver-pwg-11', points: 13, dueOffset: 8, label: 'Epic',
  },
  {
    rid: 't-pwg-epic-pengaduan', project: 'portalwarga', num: 20, title: 'Epic: Pengaduan Cepat',
    description: 'Warga dapat melaporkan masalah lingkungan dengan foto dan memantau statusnya.',
    type: 'epic', status: 'in_progress', priority: 'high', assignee: 'budi',
    epic: 't-pwg-epic-layanan', sprint: 'sp-pwg-2', component: 'cmp-pwg-layanan', version: 'ver-pwg-11', points: 8, dueOffset: 5, label: 'Epic',
  },
  {
    rid: 't-pwg-epic-notif', project: 'portalwarga', num: 21, title: 'Epic: Notifikasi Warga',
    description: 'Notifikasi status layanan melalui email dan WhatsApp agar warga selalu terinformasi.',
    type: 'epic', status: 'todo', priority: 'medium', assignee: 'rina',
    epic: 't-pwg-epic-layanan', sprint: 'sp-pwg-3', component: 'cmp-pwg-notif', version: 'ver-pwg-11', points: 8, dueOffset: 18, label: 'Epic',
  },

  /* ---- Tugas NusaPOS — Sprint 1 (selesai) ---- */
  {
    rid: 't-np-01', project: 'nusapos', num: 1, title: 'Rancang skema database kasir',
    description: 'Menentukan tabel produk, transaksi, pembayaran, dan stok untuk fondasi aplikasi.',
    type: 'task', status: 'done', priority: 'high', assignee: 'budi',
    epic: 't-np-epic-kasir', sprint: 'sp-np-1', component: 'cmp-np-kasir', version: 'ver-np-10',
    points: 5, dueOffset: -22, completedOffset: -21, label: 'Backend',
  },
  {
    rid: 't-np-02', project: 'nusapos', num: 2, title: 'Halaman login & manajemen pengguna',
    description: 'Membuat alur masuk pengguna dan pengelolaan peran dasar pemilik serta kasir.',
    type: 'story', status: 'done', priority: 'medium', assignee: 'budi',
    epic: 't-np-epic-kasir', sprint: 'sp-np-1', component: 'cmp-np-kasir', version: 'ver-np-10',
    points: 5, dueOffset: -20, completedOffset: -19, label: 'Frontend',
  },
  {
    rid: 't-np-03', project: 'nusapos', num: 3, title: 'Transaksi penjualan dasar',
    description: 'Alur tambah produk ke keranjang, hitung total, dan simpan transaksi penjualan.',
    type: 'story', status: 'done', priority: 'high', assignee: 'budi',
    epic: 't-np-epic-kasir', sprint: 'sp-np-1', component: 'cmp-np-kasir', version: 'ver-np-10',
    points: 8, dueOffset: -18, completedOffset: -17, label: 'Backend',
  },
  {
    rid: 't-np-04', project: 'nusapos', num: 4, title: 'Integrasi pembayaran QRIS statis',
    description: 'Menghasilkan kode QRIS statis untuk pembayaran dan menandai transaksi lunas.',
    type: 'story', status: 'done', priority: 'high', assignee: 'budi',
    epic: 't-np-epic-qris', sprint: 'sp-np-1', component: 'cmp-np-qris', version: 'ver-np-10',
    points: 8, dueOffset: -16, completedOffset: -16, label: 'Backend',
  },

  /* ---- Tugas NusaPOS — Sprint 0 (selesai) ---- */
  {
    rid: 't-np-05', project: 'nusapos', num: 5, title: 'Riset alur kerja kasir warung',
    description: 'Wawancara pemilik warung untuk memetakan alur transaksi harian dan kebutuhan laporan.',
    type: 'task', status: 'done', priority: 'medium', assignee: 'sari',
    epic: 't-np-epic-kasir', sprint: 'sp-np-0', component: 'cmp-np-kasir', version: 'ver-np-09',
    points: 3, dueOffset: -34, completedOffset: -33, label: 'Riset',
  },
  {
    rid: 't-np-06', project: 'nusapos', num: 6, title: 'Prototipe UI layar kasir',
    description: 'Membuat prototipe layar kasir untuk memvalidasi tata letak tombol dan keranjang.',
    type: 'task', status: 'done', priority: 'low', assignee: 'budi',
    epic: 't-np-epic-kasir', sprint: 'sp-np-0', component: 'cmp-np-kasir', version: 'ver-np-09',
    points: 3, dueOffset: -31, completedOffset: -30, label: 'Desain',
  },

  /* ---- Tugas NusaPOS — Sprint 2 (aktif) ---- */
  {
    rid: 't-np-07', project: 'nusapos', num: 7, title: 'Sinkronisasi stok antar outlet',
    description: 'Menjaga stok produk tetap konsisten saat beberapa outlet melakukan penjualan bersamaan.',
    type: 'story', status: 'in_progress', priority: 'high', assignee: 'budi',
    epic: 't-np-epic-sinkron', sprint: 'sp-np-2', component: 'cmp-np-stok', version: 'ver-np-12',
    points: 8, dueOffset: 2, label: 'Backend',
  },
  {
    rid: 't-np-08', project: 'nusapos', num: 8, title: 'Struk digital via WhatsApp',
    description: 'Mengirim ringkasan transaksi dan tautan struk digital ke pelanggan melalui WhatsApp.',
    type: 'story', status: 'in_progress', priority: 'medium', assignee: 'sari',
    epic: 't-np-epic-qris', sprint: 'sp-np-2', component: 'cmp-np-qris', version: 'ver-np-11',
    points: 5, dueOffset: 1, label: 'Frontend',
  },
  {
    rid: 't-np-09', project: 'nusapos', num: 9, title: 'Refactor modul keranjang belanja',
    description: 'Merapikan logika keranjang agar mudah diuji dan mendukung diskon per item.',
    type: 'task', status: 'review', priority: 'medium', assignee: 'budi',
    epic: 't-np-epic-kasir', sprint: 'sp-np-2', component: 'cmp-np-kasir', version: 'ver-np-11',
    points: 3, dueOffset: -1, label: 'Backend',
  },
  {
    rid: 't-np-10', project: 'nusapos', num: 10, title: 'Perbaikan bug pembulatan diskon',
    description: 'Memperbaiki selisih pembulatan saat diskon persentase diterapkan pada beberapa item.',
    type: 'bug', status: 'review', priority: 'high', assignee: 'budi',
    epic: 't-np-epic-qris', sprint: 'sp-np-2', component: 'cmp-np-qris', version: 'ver-np-11',
    points: 2, dueOffset: 3, label: 'Bug',
  },
  {
    rid: 't-np-11', project: 'nusapos', num: 11, title: 'Halaman pengaturan outlet',
    description: 'Halaman untuk mengatur nama outlet, alamat, dan preferensi struk.',
    type: 'story', status: 'todo', priority: 'medium', assignee: 'sari',
    epic: 't-np-epic-kasir', sprint: 'sp-np-2', component: 'cmp-np-kasir', version: 'ver-np-12',
    points: 5, dueOffset: 6, label: 'Frontend',
  },
  {
    rid: 't-np-12', project: 'nusapos', num: 12, title: 'Daftar produk dengan pencarian cepat',
    description: 'Menampilkan daftar produk dengan pencarian instan berdasarkan nama atau kode.',
    type: 'story', status: 'done', priority: 'medium', assignee: 'budi',
    epic: 't-np-epic-kasir', sprint: 'sp-np-2', component: 'cmp-np-kasir', version: 'ver-np-11',
    points: 5, dueOffset: -2, completedOffset: -2, label: 'Frontend',
  },
  {
    rid: 't-np-13', project: 'nusapos', num: 13, title: 'Ekspor laporan penjualan harian',
    description: 'Menambahkan tombol ekspor laporan penjualan harian ke CSV.',
    type: 'task', status: 'done', priority: 'high', assignee: 'sari',
    epic: 't-np-epic-laporan', sprint: 'sp-np-2', component: 'cmp-np-kasir', version: 'ver-np-11',
    points: 3, dueOffset: -1, completedOffset: -1, label: 'Backend',
  },

  /* ---- Tugas NusaPOS — Sprint 3 (direncanakan) ---- */
  {
    rid: 't-np-14', project: 'nusapos', num: 14, title: 'Dasbor laporan penjualan bulanan',
    description: 'Menyajikan ringkasan penjualan bulanan dalam bentuk grafik dan tabel.',
    type: 'story', status: 'todo', priority: 'high', assignee: 'sari',
    epic: 't-np-epic-laporan', sprint: 'sp-np-3', component: 'cmp-np-kasir', version: 'ver-np-12',
    points: 8, dueOffset: 16, label: 'Frontend',
  },
  {
    rid: 't-np-15', project: 'nusapos', num: 15, title: 'Filter laporan per outlet & kasir',
    description: 'Menambahkan filter outlet dan kasir pada halaman laporan penjualan.',
    type: 'task', status: 'todo', priority: 'medium', assignee: 'budi',
    epic: 't-np-epic-laporan', sprint: 'sp-np-3', component: 'cmp-np-kasir', version: 'ver-np-12',
    points: 5, dueOffset: 18, label: 'Frontend',
  },
  {
    rid: 't-np-16', project: 'nusapos', num: 16, title: 'Ekspor laporan ke PDF',
    description: 'Memungkinkan laporan penjualan diunduh dalam format PDF siap cetak.',
    type: 'task', status: 'todo', priority: 'low', assignee: 'sari',
    epic: 't-np-epic-laporan', sprint: 'sp-np-3', component: 'cmp-np-kasir', version: 'ver-np-12',
    points: 3, dueOffset: 21, label: 'Backend',
  },

  /* ---- Tugas NusaPOS — Backlog ---- */
  {
    rid: 't-np-17', project: 'nusapos', num: 17, title: 'Integrasi printer termal Bluetooth',
    description: 'Mencetak struk langsung ke printer termal Bluetooth yang umum dipakai warung.',
    type: 'story', status: 'todo', priority: 'medium', assignee: 'budi',
    epic: 't-np-epic-kasir', component: 'cmp-np-kasir', version: 'ver-np-12',
    points: 5, dueOffset: 27, label: 'Frontend',
  },
  {
    rid: 't-np-18', project: 'nusapos', num: 18, title: 'Mode offline saat internet putus',
    description: 'Tetap dapat mencatat transaksi saat internet putus lalu menyinkronkan ulang.',
    type: 'story', status: 'todo', priority: 'medium', assignee: '',
    epic: 't-np-epic-sinkron', component: 'cmp-np-stok',
    points: 8, dueOffset: 35, label: 'Backend',
  },
  {
    rid: 't-np-19', project: 'nusapos', num: 19, title: 'Rapikan panduan instalasi aplikasi',
    description: 'Menulis panduan pemasangan aplikasi untuk pemilik warung yang baru bergabung.',
    type: 'task', status: 'todo', priority: 'low', assignee: '',
    points: 2, dueOffset: 40, label: 'Dokumentasi',
  },

  /* ---- Tugas Portal Warga — Sprint 1 (selesai) ---- */
  {
    rid: 't-pwg-01', project: 'portalwarga', num: 1, title: 'Pendataan kebutuhan layanan kelurahan',
    description: 'Mengumpulkan kebutuhan layanan dari perangkat kelurahan dan perwakilan warga.',
    type: 'task', status: 'done', priority: 'high', assignee: 'sari',
    epic: 't-pwg-epic-layanan', sprint: 'sp-pwg-1', component: 'cmp-pwg-layanan', version: 'ver-pwg-10',
    points: 5, dueOffset: -32, completedOffset: -32, label: 'Riset',
  },
  {
    rid: 't-pwg-02', project: 'portalwarga', num: 2, title: 'Halaman profil & berita kelurahan',
    description: 'Halaman informasi profil kelurahan dan berita terbaru untuk warga.',
    type: 'story', status: 'done', priority: 'medium', assignee: 'rina',
    epic: 't-pwg-epic-layanan', sprint: 'sp-pwg-1', component: 'cmp-pwg-layanan', version: 'ver-pwg-10',
    points: 5, dueOffset: -28, completedOffset: -27, label: 'Frontend',
  },
  {
    rid: 't-pwg-03', project: 'portalwarga', num: 3, title: 'Formulir pengajuan surat mandiri',
    description: 'Warga dapat mengisi formulir pengajuan surat dan mengunggah berkas persyaratan.',
    type: 'story', status: 'done', priority: 'high', assignee: 'budi',
    epic: 't-pwg-epic-layanan', sprint: 'sp-pwg-1', component: 'cmp-pwg-layanan', version: 'ver-pwg-10',
    points: 8, dueOffset: -24, completedOffset: -23, label: 'Backend',
  },
  {
    rid: 't-pwg-04', project: 'portalwarga', num: 4, title: 'Rapikan data awal penduduk',
    description: 'Membersihkan dan memvalidasi data awal penduduk untuk uji coba kelurahan.',
    type: 'task', status: 'done', priority: 'low', assignee: 'sari',
    epic: 't-pwg-epic-layanan', sprint: 'sp-pwg-1', component: 'cmp-pwg-layanan', version: 'ver-pwg-08',
    points: 3, dueOffset: -25, completedOffset: -25, label: 'Riset',
  },

  /* ---- Tugas Portal Warga — Sprint 2 (aktif) ---- */
  {
    rid: 't-pwg-05', project: 'portalwarga', num: 5, title: 'Formulir pengaduan dengan foto',
    description: 'Warga melaporkan masalah lingkungan lengkap dengan foto dan lokasi.',
    type: 'story', status: 'in_progress', priority: 'high', assignee: 'budi',
    epic: 't-pwg-epic-pengaduan', sprint: 'sp-pwg-2', component: 'cmp-pwg-layanan', version: 'ver-pwg-11',
    points: 8, dueOffset: 2, label: 'Backend',
  },
  {
    rid: 't-pwg-06', project: 'portalwarga', num: 6, title: 'Peta sebaran pengaduan warga',
    description: 'Menampilkan sebaran pengaduan warga dalam peta sederhana untuk petugas kelurahan.',
    type: 'story', status: 'in_progress', priority: 'medium', assignee: 'rina',
    epic: 't-pwg-epic-pengaduan', sprint: 'sp-pwg-2', component: 'cmp-pwg-layanan', version: 'ver-pwg-11',
    points: 5, dueOffset: 4, label: 'Frontend',
  },
  {
    rid: 't-pwg-07', project: 'portalwarga', num: 7, title: 'Validasi nomor induk kependudukan',
    description: 'Memvalidasi format NIK pada formulir pengaduan dan pengajuan surat.',
    type: 'task', status: 'review', priority: 'high', assignee: 'budi',
    epic: 't-pwg-epic-pengaduan', sprint: 'sp-pwg-2', component: 'cmp-pwg-layanan', version: 'ver-pwg-11',
    points: 3, dueOffset: -1, label: 'Backend',
  },
  {
    rid: 't-pwg-08', project: 'portalwarga', num: 8, title: 'Halaman riwayat laporan warga',
    description: 'Warga dapat melihat daftar dan status terbaru laporan yang pernah dikirim.',
    type: 'story', status: 'review', priority: 'medium', assignee: 'rina',
    epic: 't-pwg-epic-pengaduan', sprint: 'sp-pwg-2', component: 'cmp-pwg-layanan', version: 'ver-pwg-11',
    points: 5, dueOffset: 5, label: 'Frontend',
  },
  {
    rid: 't-pwg-09', project: 'portalwarga', num: 9, title: 'Notifikasi status pengaduan via email',
    description: 'Mengirim email saat status pengaduan berubah menjadi diproses atau selesai.',
    type: 'story', status: 'todo', priority: 'medium', assignee: 'rina',
    epic: 't-pwg-epic-notif', sprint: 'sp-pwg-2', component: 'cmp-pwg-notif', version: 'ver-pwg-11',
    points: 5, dueOffset: 8, label: 'Backend',
  },
  {
    rid: 't-pwg-10', project: 'portalwarga', num: 10, title: 'Pengumuman jadwal posyandu',
    description: 'Menampilkan pengumuman jadwal posyandu di halaman utama portal warga.',
    type: 'task', status: 'done', priority: 'low', assignee: 'sari',
    epic: 't-pwg-epic-layanan', sprint: 'sp-pwg-2', component: 'cmp-pwg-notif', version: 'ver-pwg-11',
    points: 2, dueOffset: -1, completedOffset: -1, label: 'Frontend',
  },
  {
    rid: 't-pwg-11', project: 'portalwarga', num: 11, title: 'Perbaikan tautan unduh formulir',
    description: 'Memperbaiki tautan unduh formulir surat yang mengarah ke berkas kosong.',
    type: 'bug', status: 'done', priority: 'high', assignee: 'rina',
    epic: 't-pwg-epic-pengaduan', sprint: 'sp-pwg-2', component: 'cmp-pwg-layanan', version: 'ver-pwg-11',
    points: 1, dueOffset: -2, completedOffset: -2, label: 'Bug',
  },

  /* ---- Tugas Portal Warga — Sprint 3 (direncanakan) ---- */
  {
    rid: 't-pwg-12', project: 'portalwarga', num: 12, title: 'Integrasi WhatsApp Business API',
    description: 'Menghubungkan portal dengan WhatsApp Business API untuk notifikasi warga.',
    type: 'story', status: 'todo', priority: 'high', assignee: 'budi',
    epic: 't-pwg-epic-notif', sprint: 'sp-pwg-3', component: 'cmp-pwg-notif', version: 'ver-pwg-11',
    points: 8, dueOffset: 15, label: 'Backend',
  },
  {
    rid: 't-pwg-13', project: 'portalwarga', num: 13, title: 'Templat pesan pengumuman warga',
    description: 'Menyediakan templat pesan pengumuman yang dapat dipilih petugas kelurahan.',
    type: 'task', status: 'todo', priority: 'medium', assignee: 'rina',
    epic: 't-pwg-epic-notif', sprint: 'sp-pwg-3', component: 'cmp-pwg-notif', version: 'ver-pwg-11',
    points: 3, dueOffset: 17, label: 'Frontend',
  },
  {
    rid: 't-pwg-14', project: 'portalwarga', num: 14, title: 'Pengaturan preferensi notifikasi warga',
    description: 'Warga dapat memilih kanal notifikasi yang diinginkan untuk setiap layanan.',
    type: 'story', status: 'todo', priority: 'low', assignee: 'sari',
    epic: 't-pwg-epic-notif', sprint: 'sp-pwg-3', component: 'cmp-pwg-notif', version: 'ver-pwg-11',
    points: 5, dueOffset: 22, label: 'Frontend',
  },

  /* ---- Tugas Portal Warga — Backlog ---- */
  {
    rid: 't-pwg-15', project: 'portalwarga', num: 15, title: 'Chatbot tanya jawab layanan',
    description: 'Asisten tanya jawab sederhana untuk pertanyaan umum seputar layanan kelurahan.',
    type: 'story', status: 'todo', priority: 'medium', assignee: '',
    epic: 't-pwg-epic-layanan', component: 'cmp-pwg-layanan',
    points: 8, dueOffset: 30, label: 'Frontend',
  },
  {
    rid: 't-pwg-16', project: 'portalwarga', num: 16, title: 'Integrasi tanda tangan digital surat',
    description: 'Menambahkan tanda tangan digital pada surat yang diterbitkan kelurahan.',
    type: 'story', status: 'todo', priority: 'low', assignee: 'budi',
    epic: 't-pwg-epic-layanan', component: 'cmp-pwg-layanan', version: 'ver-pwg-11',
    points: 5, dueOffset: 34, label: 'Backend',
  },
  {
    rid: 't-pwg-17', project: 'portalwarga', num: 17, title: 'Survei kepuasan layanan warga',
    description: 'Survei singkat setelah pengaduan atau pengajuan surat selesai diproses.',
    type: 'task', status: 'todo', priority: 'medium', assignee: 'rina',
    epic: 't-pwg-epic-layanan', component: 'cmp-pwg-layanan',
    points: 3, dueOffset: 38, label: 'Frontend',
  },
  {
    rid: 't-pwg-18', project: 'portalwarga', num: 18, title: 'Dokumentasi API untuk tim kelurahan',
    description: 'Menulis dokumentasi API agar tim teknis kelurahan mudah melakukan integrasi.',
    type: 'task', status: 'todo', priority: 'low', assignee: '',
    points: 2, dueOffset: 42, label: 'Dokumentasi',
  },
];

/* ---------------- Filter tersimpan ---------------- */
const SAVED_FILTERS: Array<{
  rid: string; project: ProjectKey; name: string; query: Record<string, unknown>;
  shared: boolean; viewType: 'board' | 'list'; swimlane: string | null; creator: UserKey;
}> = [
  { rid: 'sf-np-sprint-aktif', project: 'nusapos', name: 'Sprint Aktif', query: { sprintScope: 'active' }, shared: true, viewType: 'board', swimlane: 'assignee', creator: 'sari' },
  { rid: 'sf-np-bug-prioritas', project: 'nusapos', name: 'Bug Prioritas Tinggi', query: { type: 'bug', prio: 'high' }, shared: true, viewType: 'board', swimlane: 'priority', creator: 'sari' },
  { rid: 'sf-np-epic-qris', project: 'nusapos', name: 'Epic Pembayaran QRIS', query: { epicId: 't-np-epic-qris' }, shared: true, viewType: 'board', swimlane: 'epic', creator: 'sari' },
  { rid: 'sf-np-stories-poin', project: 'nusapos', name: 'Story Berpoin', query: { type: 'story', hasPoints: true }, shared: true, viewType: 'list', swimlane: null, creator: 'sari' },
  { rid: 'sf-np-backend-pribadi', project: 'nusapos', name: 'Tugas Stok (Pribadi)', query: { q: 'stok' }, shared: false, viewType: 'board', swimlane: null, creator: 'budi' },
  { rid: 'sf-pwg-pengaduan', project: 'portalwarga', name: 'Pengaduan Sprint Aktif', query: { sprintScope: 'active', epicId: 't-pwg-epic-pengaduan' }, shared: true, viewType: 'board', swimlane: 'assignee', creator: 'sari' },
  { rid: 'sf-pwg-high', project: 'portalwarga', name: 'Prioritas Tinggi', query: { prio: 'high' }, shared: true, viewType: 'board', swimlane: 'priority', creator: 'sari' },
  { rid: 'sf-pwg-berpoin', project: 'portalwarga', name: 'Tugas Berpoin', query: { hasPoints: true }, shared: true, viewType: 'list', swimlane: null, creator: 'sari' },
  { rid: 'sf-pwg-layanan-pribadi', project: 'portalwarga', name: 'Komponen Layanan (Pribadi)', query: { componentId: 'cmp-pwg-layanan' }, shared: false, viewType: 'board', swimlane: null, creator: 'budi' },
];

/* ---------------- Aturan otomasi ---------------- */
const AUTOMATIONS: Array<{
  rid: string; name: string; project: ProjectKey | null;
  trigger: string; triggerValue: string | null; action: string; actionValue?: string;
  condition: Record<string, string> | null; runCount: number;
}> = [
  {
    rid: 'au-np-done-notify', name: 'Beri tahu penanggung jawab saat Rampung',
    project: 'nusapos', trigger: 'status_changed', triggerValue: 'done',
    action: 'notify_assignee', condition: null, runCount: 6,
  },
  {
    rid: 'au-np-review-bug', name: 'Bug masuk Review jadi prioritas tinggi',
    project: 'nusapos', trigger: 'status_changed', triggerValue: 'review',
    action: 'set_priority', actionValue: 'high', condition: { type: 'bug' }, runCount: 2,
  },
  {
    rid: 'au-np-sprint-complete', name: 'Ringkas tugas saat sprint selesai',
    project: null, trigger: 'sprint_completed', triggerValue: null,
    action: 'notify_assignee', condition: { projectId: 'p-nusapos' }, runCount: 1,
  },
  {
    rid: 'au-np-due-soon', name: 'Pengingat tugas jatuh tempo besok',
    project: 'nusapos', trigger: 'due_soon', triggerValue: null,
    action: 'notify_assignee', condition: null, runCount: 0,
  },
  {
    rid: 'au-np-comment-review', name: 'Story berkomentar masuk Review',
    project: 'nusapos', trigger: 'comment_added', triggerValue: null,
    action: 'set_status', actionValue: 'review', condition: { type: 'story' }, runCount: 3,
  },
  {
    rid: 'au-pwg-bug-created', name: 'Bug baru langsung prioritas tinggi',
    project: 'portalwarga', trigger: 'task_created', triggerValue: null,
    action: 'set_priority_high', condition: { type: 'bug' }, runCount: 4,
  },
  {
    rid: 'au-pwg-assignee-notify', name: 'Beri tahu penanggung jawab tugas prioritas tinggi',
    project: null, trigger: 'assignee_changed', triggerValue: null,
    action: 'notify_assignee', condition: { projectId: 'p-portalwarga', priority: 'high' }, runCount: 2,
  },
  {
    rid: 'au-pwg-comment-wa', name: 'Komentar tugas prioritas tinggi ke WhatsApp',
    project: 'portalwarga', trigger: 'comment_added', triggerValue: null,
    action: 'notify_whatsapp', condition: { projectId: 'p-portalwarga', priority: 'high' }, runCount: 1,
  },
];

/* ---------------- Seed ---------------- */
async function main() {
  await ensureDefaults();
  const proPlanId = await planIdFor('pro');
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const now = new Date();
  const planUntil = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  /* 1. Akun demo */
  const userIds = {} as Record<UserKey, bigint>;
  const userIdByEmail = new Map<string, bigint>();
  for (const u of DEMO_USERS) {
    const existing = await prisma.users.findUnique({ where: { email: u.email } });
    const data = {
      name: u.name,
      email: u.email,
      password: passwordHash,
      email_verified_at: now,
      is_superadmin: false,
      title: u.title,
      avatar_color: u.color,
    };
    const row = existing
      ? await prisma.users.update({ where: { id: existing.id }, data })
      : await prisma.users.create({ data });
    userIds[u.key] = row.id;
    userIdByEmail.set(u.email, row.id);
  }

  /* 2. Workspace demo (dedicated, Pro) */
  let ws = await prisma.workspaces.findUnique({ where: { slug: WORKSPACE_SLUG } });
  if (!ws) {
    ws = await prisma.workspaces.create({
      data: {
        name: 'Studio Nusa Digital',
        slug: WORKSPACE_SLUG,
        owner_id: userIds.demo,
        plan_id: proPlanId,
        plan_until: planUntil,
        rev: 0,
      },
    });
  } else {
    ws = await prisma.workspaces.update({
      where: { id: ws.id },
      data: {
        name: 'Studio Nusa Digital',
        owner_id: userIds.demo,
        plan_id: proPlanId,
        plan_until: planUntil,
        deleted_at: null,
        rev: { increment: 1 },
      },
    });
  }
  const wsId = ws.id;
  const roleIds = await ensureWorkspaceRoles(prisma, wsId);

  await Promise.all(DEMO_USERS.map((u) => prisma.users.update({
    where: { id: userIds[u.key] },
    data: { default_workspace_id: wsId },
  })));

  for (const u of DEMO_USERS) {
    const legacyRole = u.workspaceRole;
    const roleId = roleIds.get(legacyRole) ?? null;
    await prisma.workspace_members.upsert({
      where: { workspace_id_user_id: { workspace_id: wsId, user_id: userIds[u.key] } },
      update: { role: legacyRole, role_id: roleId },
      create: {
        workspace_id: wsId, user_id: userIds[u.key], role: legacyRole, role_id: roleId,
        joined_at: now,
      },
    });
  }

  /* 3. Modul time tracking aktif */
  const timeTracking = await prisma.modules.findUnique({ where: { code: 'time_tracking' }, select: { id: true } });
  if (timeTracking) {
    await prisma.workspace_modules.upsert({
      where: { workspace_id_module_id: { workspace_id: wsId, module_id: timeTracking.id } },
      update: { enabled_by: userIds.demo, enabled_at: now },
      create: { workspace_id: wsId, module_id: timeTracking.id, enabled_by: userIds.demo, enabled_at: now },
    });
  }

  /* 4. Profil perusahaan */
  await prisma.company_profiles.upsert({
    where: { workspace_id: wsId },
    update: {
      name: 'Studio Nusa Digital',
      address: 'Jl. Melati No. 21, Bandung, Jawa Barat',
      email: 'halo@studionusa.id',
      phone: '022-555-0198',
      tax_id: 'NPWP 01.234.567.8-901.000',
      bank_name: 'Bank Nusantara',
      bank_number: '123-456-7890',
      bank_holder: 'Studio Nusa Digital',
      prefix: 'SND',
      note: 'Mitra pengembangan produk digital untuk UMKM dan pemerintah daerah.',
    },
    create: {
      workspace_id: wsId,
      name: 'Studio Nusa Digital',
      address: 'Jl. Melati No. 21, Bandung, Jawa Barat',
      email: 'halo@studionusa.id',
      phone: '022-555-0198',
      tax_id: 'NPWP 01.234.567.8-901.000',
      bank_name: 'Bank Nusantara',
      bank_number: '123-456-7890',
      bank_holder: 'Studio Nusa Digital',
      prefix: 'SND',
      note: 'Mitra pengembangan produk digital untuk UMKM dan pemerintah daerah.',
    },
  });

  /* 5. Label task */
  const labelNames = Array.from(new Set(TASKS.map((t) => t.label).filter(Boolean)));
  const defaultLabels = ['Ide', 'Dikerjakan', 'Review', 'Rampung', 'Desain', 'Bug'];
  for (const name of Array.from(new Set([...defaultLabels, ...labelNames]))) {
    await prisma.task_labels.upsert({
      where: { workspace_id_name: { workspace_id: wsId, name } },
      update: {},
      create: { workspace_id: wsId, name, color: '#0F9D8A' },
    });
  }
  const labelRows = await prisma.task_labels.findMany({ where: { workspace_id: wsId }, select: { id: true, name: true } });
  const labelIdByName = new Map(labelRows.map((l) => [l.name, l.id]));

  /* 6. Space */
  let space = await prisma.spaces.findFirst({ where: { workspace_id: wsId, rid: 'spc-produk' } });
  const spaceData = { name: 'Produk & Teknologi', description: 'Inisiatif produk digital Studio Nusa Digital.', deleted_at: null };
  space = space
    ? await prisma.spaces.update({ where: { id: space.id }, data: spaceData })
    : await prisma.spaces.create({ data: { workspace_id: wsId, rid: 'spc-produk', ...spaceData } });

  /* 7. Proyek */
  const projectIds = {} as Record<ProjectKey, bigint>;
  const projectByRid = new Map<string, bigint>();
  for (const p of PROJECTS) {
    const existing = await prisma.projects.findFirst({ where: { workspace_id: wsId, rid: p.rid } });
    const data = {
      workspace_id: wsId,
      space_id: space.id,
      name: p.name,
      short_name: p.shortName,
      ticket_key: p.ticketKey,
      description: p.description,
      status: 'active' as const,
      owner_id: userIds.sari,
      start_date: rel(p.startOffset),
      due_date: rel(p.dueOffset),
      budget: p.budget,
      docs_content: p.docs,
      enable_epics: true,
      enable_sprints: true,
      board_swimlane: p.swimlane,
      wip_limits_json: p.wipLimits ? JSON.stringify(p.wipLimits) : null,
      deleted_at: null,
    };
    const row = existing
      ? await prisma.projects.update({ where: { id: existing.id }, data })
      : await prisma.projects.create({ data: { ...data, rid: p.rid } });
    projectIds[p.key] = row.id;
    projectByRid.set(p.rid, row.id);

    // Anggota proyek: sari manager, budi member, rina viewer (NusaPOS) / member (Portal Warga)
    const roleMap: Array<[UserKey, 'manager' | 'member' | 'viewer']> = [
      ['sari', 'manager'],
      ['budi', 'member'],
      ['rina', p.key === 'nusapos' ? 'viewer' : 'member'],
    ];
    for (const [uk, role] of roleMap) {
      await prisma.project_members.upsert({
        where: { project_id_user_id: { project_id: row.id, user_id: userIds[uk] } },
        update: { role },
        create: { project_id: row.id, user_id: userIds[uk], role },
      });
    }

    // Tampilan papan default + filter tersimpan terpilih
    const configJson = JSON.stringify(p.viewConfig);
    const view = await prisma.project_views.findFirst({ where: { project_id: row.id, type: 'kanban' } });
    if (view) {
      await prisma.project_views.update({ where: { id: view.id }, data: { config_json: configJson, position: 0 } });
    } else {
      await prisma.project_views.create({ data: { project_id: row.id, type: 'kanban', config_json: configJson, position: 0 } });
    }
  }

  /* 8. Sprint */
  const sprintIds = new Map<string, bigint>();
  for (const s of SPRINTS) {
    const projectId = projectIds[s.project];
    const existing = await prisma.sprints.findFirst({ where: { workspace_id: wsId, rid: s.rid } });
    const data = {
      workspace_id: wsId,
      project_id: projectId,
      name: s.name,
      goal: s.goal,
      start_date: rel(s.startOffset),
      end_date: rel(s.endOffset),
      status: s.status,
      created_by: userIds.sari,
      deleted_at: null,
    };
    const row = existing
      ? await prisma.sprints.update({ where: { id: existing.id }, data })
      : await prisma.sprints.create({ data: { ...data, rid: s.rid } });
    sprintIds.set(s.rid, row.id);
  }

  /* 9. Komponen */
  const componentIds = new Map<string, bigint>();
  for (const c of COMPONENTS) {
    const existing = await prisma.project_components.findFirst({ where: { workspace_id: wsId, rid: c.rid } });
    const data = {
      workspace_id: wsId,
      project_id: projectIds[c.project],
      name: c.name,
      description: c.description,
      lead_id: c.lead ? userIds[c.lead] : null,
      deleted_at: null,
    };
    const row = existing
      ? await prisma.project_components.update({ where: { id: existing.id }, data })
      : await prisma.project_components.create({ data: { ...data, rid: c.rid } });
    componentIds.set(c.rid, row.id);
  }

  /* 10. Versi */
  const versionIds = new Map<string, bigint>();
  for (const v of VERSIONS) {
    const existing = await prisma.project_versions.findFirst({ where: { workspace_id: wsId, rid: v.rid } });
    const data = {
      workspace_id: wsId,
      project_id: projectIds[v.project],
      name: v.name,
      description: v.description,
      status: v.status,
      start_date: rel(v.startOffset),
      release_date: rel(v.releaseOffset),
      deleted_at: null,
    };
    const row = existing
      ? await prisma.project_versions.update({ where: { id: existing.id }, data })
      : await prisma.project_versions.create({ data: { ...data, rid: v.rid } });
    versionIds.set(v.rid, row.id);
  }

  /* 11. Tugas & Epic (epic lebih dulu di daftar) */
  const taskIds = new Map<string, bigint>();
  for (const t of TASKS) {
    const existing = await prisma.tasks.findFirst({ where: { workspace_id: wsId, rid: t.rid } });
    const epicId = t.epic ? taskIds.get(t.epic) ?? null : null;
    const data = {
      workspace_id: wsId,
      project_id: projectIds[t.project],
      parent_task_id: null,
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      assignee_id: t.assignee ? userIds[t.assignee] : null,
      due_date: t.dueOffset !== undefined ? rel(t.dueOffset) : null,
      position: t.num,
      completed_at: t.status === 'done' ? at(rel(t.completedOffset ?? t.dueOffset ?? 0)) : null,
      num: t.num,
      label: t.label,
      start_date: null,
      estimated_hours: null,
      is_milestone: false,
      type: t.type,
      epic_id: epicId,
      sprint_id: t.sprint ? sprintIds.get(t.sprint) ?? null : null,
      story_points: t.points ?? null,
      component_id: t.component ? componentIds.get(t.component) ?? null : null,
      fix_version_id: t.version ? versionIds.get(t.version) ?? null : null,
      created_by: userIds.sari,
      deleted_at: null,
    };
    const row = existing
      ? await prisma.tasks.update({ where: { id: existing.id }, data })
      : await prisma.tasks.create({ data: { ...data, rid: t.rid } });
    taskIds.set(t.rid, row.id);

    const labelId = labelIdByName.get(t.label);
    if (labelId) {
      await prisma.task_label_pivot.deleteMany({ where: { task_id: row.id } });
      await prisma.task_label_pivot.create({ data: { task_id: row.id, label_id: labelId } });
    }
  }

  /* 12. Filter tersimpan */
  for (const f of SAVED_FILTERS) {
    const existing = await prisma.saved_filters.findFirst({ where: { workspace_id: wsId, rid: f.rid } });
    const data = {
      workspace_id: wsId,
      project_id: projectIds[f.project],
      name: f.name,
      query_json: JSON.stringify(f.query),
      is_shared: f.shared,
      view_type: f.viewType,
      swimlane: f.swimlane,
      created_by: userIds[f.creator],
      deleted_at: null,
    };
    if (existing) await prisma.saved_filters.update({ where: { id: existing.id }, data });
    else await prisma.saved_filters.create({ data: { ...data, rid: f.rid } });
  }

  /* 13. Otomasi */
  for (const a of AUTOMATIONS) {
    const existing = await prisma.automation_rules.findFirst({ where: { workspace_id: wsId, rid: a.rid } });
    const actionJson: Record<string, unknown> = { action: a.action, value: a.triggerValue ?? null };
    if (a.actionValue) actionJson.actionValue = a.actionValue;
    const data = {
      workspace_id: wsId,
      project_id: a.project ? projectIds[a.project] : null,
      name: a.name,
      trigger_type: a.trigger,
      condition_json: a.condition ? JSON.stringify(a.condition) : null,
      action_json: JSON.stringify(actionJson),
      is_active: true,
      created_by: userIds.sari,
      run_count: a.runCount,
    };
    if (existing) await prisma.automation_rules.update({ where: { id: existing.id }, data });
    else await prisma.automation_rules.create({ data: { ...data, rid: a.rid } });
  }

  /* Ringkasan */
  const [taskCount, sprintCount, componentCount, versionCount, filterCount, ruleCount] = await Promise.all([
    prisma.tasks.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.sprints.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.project_components.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.project_versions.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.saved_filters.count({ where: { workspace_id: wsId, deleted_at: null } }),
    prisma.automation_rules.count({ where: { workspace_id: wsId } }),
  ]);

  console.log('\nDemo data berhasil disiapkan.');
  console.log(`Workspace : Studio Nusa Digital (${WORKSPACE_SLUG}) — paket Pro`);
  console.log(`Proyek    : ${PROJECTS.map((p) => `${p.shortName} [${p.ticketKey}]`).join(', ')}`);
  console.log(`Isi       : ${taskCount} tugas/epic, ${sprintCount} sprint, ${componentCount} komponen, ${versionCount} versi, ${filterCount} filter tersimpan, ${ruleCount} otomasi`);
  console.log('\nAkun demo (semua memakai kata sandi yang sama):');
  for (const u of DEMO_USERS) {
    const role = u.workspaceRole === 'owner' ? 'Pemilik' : u.workspaceRole === 'admin' ? 'Pengelola' : 'Anggota';
    console.log(`- ${u.email.padEnd(20)} | ${DEMO_PASSWORD} | ${role} workspace`);
  }
  console.log('\nCatatan peran proyek:');
  console.log('- sari@rampung.id  : Manajer di NusaPOS dan Portal Warga');
  console.log('- budi@rampung.id  : Anggota di NusaPOS dan Portal Warga');
  console.log('- rina@rampung.id  : Hanya baca (viewer) di NusaPOS, Anggota di Portal Warga');
}

main()
  .catch((err) => {
    console.error('Gagal menyiapkan demo data:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
