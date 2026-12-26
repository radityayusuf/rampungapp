# Product Requirements Document (PRD) — Rampung

| Field | Keterangan |
|---|---|
| Nama produk | Rampung — Dari Ide Sampai Rampung |
| Versi dokumen | 2.0 |
| Tanggal | 1 Desember 2026 |
| Status | Final untuk referensi produk & teknis |
| Bahasa produk | Bahasa Indonesia |
| Jenis produk | Aplikasi web SaaS: manajemen proyek + business suite |
| Perubahan dari v1.0 | Penambahan Bab 13: Model Data & Relasi Tabel; penajaman kriteria penerimaan; penambahan matriks akses per peran |

---

## 1. Ringkasan Eksekutif

Rampung adalah aplikasi manajemen proyek dan business suite berbahasa Indonesia yang dirancang untuk tim UMKM, agensi, startup, kontraktor, dan kampus. Produk ini menyatukan pengelolaan proyek, tugas, kolaborasi tim, pelanggan, keuangan, dan SDM dalam satu workspace.

Nilai utama yang ditawarkan:

- **Satu tempat untuk seluruh proses kerja** — dari perencanaan, pengerjaan, pelaporan, sampai penagihan.
- **Multi-view proyek** — Kanban, List, Kalender, Timeline, Tabel, dan Docs dapat dipilih sesuai kebutuhan tim.
- **Sinkronisasi antar perangkat dan anggota** — semua perubahan tersinkron secara real-time.
- **Modul bisnis opsional** — Time Tracking, CRM, Keuangan, dan SDM dapat diaktifkan sesuai paket.
- **Transparansi integrasi** — fitur yang bergantung pada layanan luar tidak pernah berpura-pura berhasil; tanpa kredensial, statusnya ditampilkan apa adanya.
- **Model langganan yang ditegakkan server** — batas paket, penagihan, dan verifikasi pembayaran dikelola Superadmin.

---

## 2. Konteks & Masalah yang Diselesaikan

### 2.1 Konteks

Tim kecil dan menengah di Indonesia umumnya menggunakan beberapa alat terpisah untuk mengelola pekerjaan: chat untuk koordinasi, spreadsheet untuk tugas, aplikasi kalender untuk tenggat, dan berkas terpisah untuk invoice. Akibatnya:

- Informasi tersebar dan tidak sinkron.
- Progres proyek sulit dipantau tanpa laporan manual.
- Hubungan antara tugas, waktu kerja, klien, dan tagihan tidak terlihat.
- Tidak ada kontrol akses yang jelas antara Pemilik, Pengelola, Anggota, dan klien.

### 2.2 Masalah yang Diatasi

| Masalah | Solusi Rampung |
|---|---|
| Data proyek tersebar di banyak alat | Satu workspace terpusat untuk proyek, tugas, dokumen, dan diskusi |
| Sulit melihat status pekerjaan | Enam tampilan proyek, dashboard, dan grafik burndown |
| Tugas dan tenggat terlewat | Notifikasi, inbox, filter tenggat, dan kalender |
| Waktu kerja tidak tercatat | Modul Time Tracking dengan timer dan laporan jam |
| Klien dan deal tidak terkelola | Modul CRM dengan pipeline dan basis data klien |
| Invoice dan pengeluaran manual | Modul Keuangan dengan invoice, pengeluaran, dan anggaran |
| Akses klien tidak aman | Portal klien publik baca-saja berbasis token |
| Pembayaran dan paket sulit diawasi | Panel Superadmin untuk verifikasi, harga, dan kesehatan sistem |

---

## 3. Tujuan Produk

### 3.1 Tujuan Utama

- Menyediakan satu aplikasi kerja untuk tim Indonesia dengan alur kerja dari ide hingga selesai.
- Menjaga integritas data: semua data berasal dari server, bukan data contoh atau mode lokal.
- Memberikan kontrol akses dan batasan paket yang ditegakkan di sisi server.
- Menyediakan pengalaman yang transparan untuk fitur eksternal (WhatsApp, AI, email, Google).

### 3.2 Tujuan Bisnis

- Mengonversi workspace gratis ke paket berbayar (Pro/Bisnis/Enterprise).
- Menyederhanakan penagihan manual melalui QRIS/transfer dan bukti pembayaran yang diverifikasi.
- Memberikan Superadmin kendali penuh atas harga, batas, dan pengaturan pembayaran.

### 3.3 Non-Tujuan

- Tidak menyediakan pembayaran otomatis melalui penyedia pihak ketiga (tidak memakai Midtrans).
- Tidak menyediakan data dummy atau mode demo lokal sebagai pengganti data nyata.
- Tidak mengirim notifikasi otomatis ke Slack/Discord saat tugas berubah (baru uji kirim manual).
- Tidak mendukung pesan template WhatsApp yang disetujui Meta (baru pesan teks bebas dalam jendela 24 jam).

---

## 4. Pengguna & Peran

| Peran | Deskripsi | Hak Utama |
|---|---|---|
| Pemilik | Pembuat workspace dan penanggung jawab paket (kunci API tetap `owner`) | Kelola anggota, paket, modul, keuangan, dan semua data workspace |
| Pengelola | Pengelola operasional workspace (kunci API tetap `admin`) | Mirip Pemilik, kecuali tindakan sensitif tertentu (hapus workspace, ubah pemilik) |
| Anggota | Pelaksana tugas | Membuat/mengerjakan tugas, mengomentari, melihat proyek yang ditugaskan |
| Keuangan | Pengelola CRM & keuangan | Akses modul CRM dan Keuangan sesuai izin |
| Klien (Portal) | Pihak eksternal penerima layanan | Baca-saja terhadap data yang dibagikan melalui tautan portal |
| Superadmin | Pengelola seluruh platform | Kelola paket, harga, pembayaran, pengguna, workspace, dan status sistem |

> **Catatan:** Peran ditegakkan di server, bukan hanya di tampilan. Istilah di UI memakai **Pemilik** dan **Pengelola**; kunci API/internal tetap `owner` dan `admin` agar kompatibel.

### 4.1 Matriks Akses per Peran

Matriks di bawah menggambarkan **peran bawaan**. Sejak RBAC granular (bab 4.2), Pemilik dapat mengubah izin peran bawaan (kecuali peran Pemilik yang terkunci) dan membuat peran kustom per workspace. Di dalam proyek, peran tingkat proyek (bab 4.3) dapat membatasi lebih lanjut.

| Kemampuan | Pemilik | Pengelola | Anggota | Keuangan | Klien Portal | Superadmin |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Kelola anggota workspace | ✓ | ✓ | — | — | — | ✓ |
| Ubah paket & modul | ✓ | — | — | — | — | ✓ |
| Buat/ubah proyek | ✓ | ✓ | Sesuai penugasan | — | — | ✓ |
| Buat/ubah tugas | ✓ | ✓ | ✓ | — | — | ✓ |
| Komentar & @mention | ✓ | ✓ | ✓ | — | — | ✓ |
| Time Tracking | ✓ | ✓ | ✓ (jika modul aktif) | — | — | ✓ |
| CRM & Keuangan | ✓ | ✓ | — | ✓ | — | ✓ |
| Verifikasi pembayaran | — | — | — | — | — | ✓ |
| Hapus workspace | ✓ | — | — | — | — | ✓ |

### 4.2 RBAC Granular per Workspace

- **Akun** tetap satu tabel `users` untuk semua orang (termasuk admin & superadmin).
- **Peran workspace** disimpan di `roles` + `role_permissions` (katalog 40 izin di `permissions`), dan anggota menunjuk perannya lewat `workspace_members.role_id`.
- Setiap workspace memiliki peran bawaan: **Pemilik** (semua izin, terkunci), **Pengelola** (operasional penuh kecuali kelola peran, modul, langganan, dan ubah peran anggota), **Anggota** (proyek & tugas, waktu, cuti; tanpa CRM/Keuangan/Anggota), **Keuangan** (CRM + keuangan), dan **Klien** (hanya lihat proyek yang ditugaskan). Kunci internal kelima peran tetap `owner`/`admin`/`member`/`finance`/`viewer`.
- Pemilik dapat **membuat peran kustom**, mengatur per halaman **Tidak akses / Lihat / Kelola** plus aksi lanjutan (mis. hapus tugas siapa pun, lihat jam semua anggota, setujui cuti, tandai invoice lunas), serta mengembalikan peran bawaan ke pengaturan awal.
- Halaman bermodul hanya dapat dibuka jika izinnya dimiliki **dan** modul aktif di paket/workspace.
- Perubahan peran/izin langsung berlaku di permintaan berikutnya (server selalu memeriksa izin terkini, bukan klaim klien) dan menaikkan `rev` workspace.
- Izin `proyek.scope_assigned` bersifat opsional (default nonaktif): bila diaktifkan pada sebuah peran, pengguna hanya melihat proyek tempat ia menjadi anggota proyek (atau pemilik/pembuat proyek). Izin ini tetap menjadi plafon dan dapat digabung dengan peran tingkat proyek.
- Semua tindakan sensitif (ubah peran/izin, undang/keluarkan anggota, ubah paket, aktifkan modul, verifikasi pembayaran, grant/revoke superadmin) dicatat di `audit_events` (server-side) dan dapat dibaca dengan izin `audit.view`.
- **Superadmin platform** tidak lagi disimpan di kolom `users`; kewenangannya berupa grant di tabel `platform_admins`. Superadmin bukan peran workspace dan tidak otomatis bisa membaca data workspace pelanggan lewat `/sync`.

### 4.3 Peran Tingkat Proyek (`project_members.role`)

Izin workspace tetap menjadi **plafon**; peran proyek hanya membatasi lebih lanjut di dalam proyek tertentu.

| Peran proyek | Label UI | Hak utama |
|---|---|---|
| `manager` | Manajer | Mengelola pengaturan proyek, menghapus proyek, dan mengatur anggota proyek (sesuai izin workspace) |
| `member` | Anggota | Membuat/mengubah/memindahkan tugas, komentar, aktivitas, dan catatan waktu — tidak dapat mengubah pengaturan/menghapus proyek atau mengatur anggota |
| `viewer` | Penonton | Hanya baca; semua operasi tulis pada proyek/tugas/komentar/aktivitas/waktu ditolak server |

- **Pemilik workspace dan pembuat proyek** (`projects.owner_id`) selalu berperan Manajer, termasuk bila kepemilikan proyek lama diisi lewat backfill.
- **Bukan anggota proyek** (tidak ada baris `project_members`) tidak dibatasi peran proyek dan tetap mengikuti izin workspace seperti sebelumnya. Akses baca proyek tetap mengikuti `proyek.scope_assigned`/keanggotaan.
- Mengatur anggota proyek (tambah/keluarkan/ubah peran) memerlukan peran proyek Manajer **dan** izin workspace `proyek.manage_members`; perubahan minimal harus menyisakan satu Manajer dan peran harus salah satu dari `manager`/`member`/`viewer`.
- Payload `/api/sync` proyek memuat `ownerId`, `members: [{ userId, role }]`, `myRole` (peran pengguna saat ini), dan `memberIds` (kompatibilitas lama; hanya dikirim bila pengguna memiliki `proyek.manage` atau `proyek.manage_members`). Sinkronisasi `memberIds` saja mempertahankan peran lama dan memberi anggota baru peran default `member`.
- Tugas yang dipindahkan ke proyek lain diperiksa terhadap peran proyek asal **dan** tujuan (mis. Penonton di tujuan ditolak).
- Proyek lama di-backfill secara idempoten: `owner_id` diisi dari anggota proyek pertama, lalu pembuat tugas pertama, lalu pemilik workspace; pemilik dipastikan memiliki baris Manajer. Peran sistem `admin` yang sudah ada diganti namanya menjadi **Pengelola**.

---

## 5. Cakupan Fitur (Scope)

### 5.1 Fitur Inti (Berjalan Tanpa Konfigurasi Tambahan)

| ID | Fitur | Deskripsi | Kriteria Penerimaan |
|---|---|---|---|
| FR-01 | Registrasi & login | Daftar, masuk, keluar, token per perangkat | Pengguna dapat masuk dan token berlaku per perangkat |
| FR-02 | Sesi | Masa berlaku sesi 30 hari | Sesi kedaluwarsa setelah 30 hari tidak digunakan |
| FR-03 | Lupa & reset sandi | Permintaan tautan reset dan penggantian sandi | Tautan reset valid sekali pakai; tanpa SMTP tautan dicetak di log server |
| FR-04 | Login Google | Autentikasi dengan akun Google | Tombol Google aktif hanya bila kredensial tersedia |
| FR-05 | Undangan tim | Undang anggota via email dengan peran tertentu | Token undangan dapat dibuka dan diterima; email aktif bila SMTP dikonfigurasi |
| FR-06 | Manajemen anggota | Ubah peran dan keluarkan anggota | Peran divalidasi server; anggota yang dikeluarkan kehilangan akses |
| FR-07 | Token API pribadi | Buat, lihat, dan hapus token API | Token hanya dapat dikelola oleh pemiliknya |
| FR-08 | Proyek | Buat, ubah, arsipkan, dan hapus proyek | Proyek memiliki status aktif, anggota beserta peran proyek (Manajer/Anggota/Penonton), tenggat, dan ringkasan; pembuat selalu Manajer |
| FR-09 | Tampilan proyek | Kanban, List, Backlog (bila Sprint aktif), Kalender, Timeline, Tabel, Docs | Pengguna dapat berpindah tampilan tanpa kehilangan data; filter terakhir diingat per proyek; filter tersimpan dapat membuka mode papan atau daftar |
| FR-10 | Tugas | Buat, ubah, pindahkan status, tetapkan penanggung jawab | Status, tenggat, prioritas, label, jenis tiket (Tugas/Cerita/Bug/Epic), Epic induk, Sprint, poin cerita, komponen, versi perbaikan, dan deskripsi tersimpan |
| FR-11 | Subtask | Pecah tugas menjadi subtask | Progres subtask dihitung otomatis |
| FR-12 | Komentar & @mention | Diskusi pada tugas dan sebutan anggota | Anggota yang disebut mendapat notifikasi |
| FR-13 | Dependensi tugas | Tandai tugas bergantung pada tugas lain | Ketergantungan tersimpan dan ditampilkan |
| FR-14 | Template proyek | Buat proyek dari template yang sudah ada | Template menghasilkan struktur proyek baru |
| FR-15 | Otomasi jika–maka | Aturan otomatis berdasarkan pemicu, kondisi opsional (proyek/prioritas/jenis tiket), dan aksi | Pemicu: tugas dibuat, status/prioritas/penanggung jawab berubah, jatuh tempo dekat, komentar ditambahkan, sprint selesai. Aksi: beri tahu penanggung jawab/WhatsApp/klien, atur prioritas tinggi/prioritas tertentu, atur status. Aturan hanya dijalankan oleh pemilik/admin |
| FR-16 | Burndown & ringkasan | Grafik dan ringkasan proyek | Dihitung server dari data nyata |
| FR-17 | Ekspor | Ekspor CSV dan kalender .ics | Berkas terunduh dengan data sesuai filter |
| FR-18 | Lampiran | Unggah berkas pada tugas/proyek | Jenis dan ukuran berkas divalidasi |
| FR-19 | Dashboard | Statistik tugas aktif, terlambat, jam, dan proyek | Angka sesuai data workspace terkini |
| FR-20 | Tugas saya & inbox | Daftar tugas pribadi dan notifikasi | Notifikasi menampilkan waktu relatif dan tautan ke objek |
| FR-21 | Command palette | Pencarian cepat lintas halaman | Pengguna dapat menavigasi melalui pintasan |
| FR-22 | Sinkronisasi | Sinkron data antar perangkat/anggota | Perubahan tampil di perangkat lain (rev atomik, polling 8 detik, WebSocket) |
| FR-23 | Portal klien | Tampilan baca-saja untuk klien | Diakses via token; klien tidak dapat mengubah data |
| FR-24 | Epic & jenis tiket | Jenis tiket Tugas/Cerita/Bug/Epic dan hierarki Epic multi-level (opsional per proyek) | Epic harus bertipe Epic, berada di proyek yang sama, tanpa siklus; Epic dapat memiliki Epic anak/cucu; filter Epic menyertakan turunannya; nonaktif per proyek tetap valid tanpa Epic |
| FR-25 | Backlog & Sprint | Sprint (nama, tujuan, tanggal, status) dan Backlog = tugas tanpa sprint | Hanya satu sprint aktif per proyek; menyelesaikan sprint mengembalikan tugas belum rampung ke Backlog dan menyimpan riwayat tugas rampung |
| FR-26 | Filter tersimpan & aksi massal | Simpan/muat filter (pribadi/dibagikan) dengan mode papan/daftar dan swimlane opsional, serta ubah/hapus banyak tugas sekaligus | Filter pribadi hanya untuk pembuat & Manajer; aksi massal menghormati peran proyek dan batas WIP |
| FR-27 | Swimlane & batas WIP | Kelompokkan papan per penanggung jawab/prioritas/Epic/label dan batasi jumlah tugas per status | Batas WIP diperiksa server saat memindahkan atau mengubah tugas; klien menolak lebih awal untuk UX |
| FR-28 | Riwayat terstruktur | Catatan aktivitas menyimpan bidang, nilai lama, dan nilai baru | Riwayat perubahan status/prioritas/penanggung jawab/Epic/Sprint/komponen/versi/poin cerita dll. tampil sebagai "dari → menjadi" |
| FR-29 | Poin cerita, komponen & rilis | Poin cerita per tugas; komponen proyek (dengan penanggung jawab) dan versi/rilis (status belum rilis/rilis/arsip) | Komponen dan versi dikelola Manajer di pengaturan proyek; tautan tugas dibersihkan saat komponen/versi dihapus; tidak mengubah alur status tetap Ide/Dikerjakan/Review/Rampung |

### 5.2 Modul Bisnis (Aktif Melalui Toko Modul)

| Modul | Fitur | Deskripsi |
|---|---|---|
| Time Tracking | Timer & catatan manual | Mulai/hentikan timer, tambah catatan waktu manual, ubah/hapus catatan |
| Time Tracking | Tarif per jam | Tarif diatur pemilik/admin dan dipakai untuk perhitungan biaya |
| Time Tracking | Rekap mingguan | Grafik jam per hari dan total jam periode |
| CRM | Pipeline deal | Tahapan deal, nilai, klien, status menang/kalah |
| CRM | Basis klien | Nama perusahaan, kontak, email, telepon, status, total nilai deal |
| CRM | Aksi cepat | Chat WhatsApp dan email langsung dari data klien |
| Keuangan | Invoice | Nomor otomatis, tanggal terbit, jatuh tempo, item, pajak, catatan |
| Keuangan | Cetak invoice | Pratinjau dan cetak dengan profil perusahaan |
| Keuangan | Pengeluaran | Kategori, jumlah, tanggal, proyek terkait |
| Keuangan | Anggaran | Persentase anggaran terpakai per workspace/proyek |
| Keuangan | Tandai lunas | Pelunasan manual setelah dana diterima |
| Keuangan | Pengingat jatuh tempo | Invoice lewat jatuh tempo ditandai dan diingatkan |
| SDM | Data karyawan | Pengelolaan data SDM dasar |
| SDM | Cuti | Pengajuan cuti dengan jenis, tanggal mulai/selesai, dan alasan |

> **Aturan modul:** Setelah naik paket, modul bisnis otomatis dipasang sesuai paket (Pro: 1 modul bisnis; Bisnis/Enterprise: semua modul bisnis). Workspace yang sudah berbayar tetapi belum punya baris modul juga diperbaiki saat server mulai. Modul tetap dapat dimatikan lewat Toko Modul.

### 5.3 Integrasi Eksternal

| Integrasi | Fungsi | Variabel Konfigurasi | Tanpa Kredensial |
|---|---|---|---|
| WhatsApp Business Cloud API | Kirim pesan teks ke klien | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | HTTP 503; otomasi dilewati dengan alasan |
| Asisten AI (Claude) | Pemecahan tugas dan ringkasan proyek | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Fallback template kata kunci, diberi label "bukan AI" |
| Email SMTP | Undangan dan reset sandi (HTML bermerek) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Tautan dicetak di log; UI menyatakan email gagal |
| Login Google | Autentikasi Google | `GOOGLE_CLIENT_ID` + origin terdaftar | Tombol Google tidak berfungsi |
| Superadmin awal | Penentuan superadmin pertama | `SUPERADMIN_EMAILS` (email terverifikasi Google) | Hanya role superadmin di database |
| Webhook | Uji kirim ke alamat webhook resmi | — | Hanya uji kirim manual |

Halaman Integrasi menampilkan status nyata dari pemeriksaan server. Pemeriksaan kredensial bersifat baca-saja: tidak menagih biaya atau mengirim pesan.

> **Batasan WhatsApp:** Meta hanya mengirim pesan teks bebas ke penerima yang menghubungi nomor bisnis dalam 24 jam terakhir. Status "accepted" berarti diterima Meta, bukan dibaca.

### 5.4 Paket & Penagihan

| Paket | Harga | Batas & Fitur |
|---|---|---|
| Gratis | Rp0 | 5 anggota, 3 proyek aktif, 1 GB; modul bisnis nonaktif |
| Pro | Rp149.000/tim/bulan | Sampai 10 anggota, proyek tanpa batas, 1 modul bisnis |
| Bisnis | Rp349.000/tim/bulan | Sampai 30 anggota, semua modul, Integrasi, WhatsApp, AI, webhook, portal klien |
| Enterprise | Negosiasi | Ditetapkan Superadmin di Workspace & paket |

**Alur pembelian (3 langkah):**

1. **Pilih paket** — kartu terpilih dan ringkasan pesanan.
2. **Bayar & unggah bukti** — transfer dengan kode unik Rp1–999; unggah bukti PNG/JPG/WebP/PDF maks 5 MB.
3. **Verifikasi** — Superadmin menyetujui atau menolak dengan alasan.

**Aturan penagihan:**

- Harga tetap per tim, bukan per pengguna; tagihan = harga paket × bulan (tahunan dibayar 10 bulan untuk 12 bulan) + kode unik.
- Tagihan berlaku 48 jam; beralih paket membatalkan tagihan lama yang belum dibayar.
- Perpanjangan paket yang sama ditambahkan ke akhir masa aktif; tidak diperpanjang otomatis.
- Masa aktif habis → workspace kembali ke paket Gratis.
- Uji coba Pro 14 hari hanya sekali per workspace.
- Bukti pembayaran hanya dapat dibuka oleh pembeli dan Superadmin.
- Pelanggaran batas ditolak server: anggota (402), proyek aktif (403), penyimpanan (402), fitur di atas paket (402).
- Harga, batas, masa uji coba, jumlah modul Pro, dan isi halaman harga dapat diubah Superadmin dan langsung berlaku.

### 5.5 Panel Superadmin (`#/admin`)

| Area | Fitur |
|---|---|
| Dasbor | Jumlah pengguna, workspace berbayar/gratis, pendapatan, antrean verifikasi, sebaran paket, kondisi sistem |
| Workspace & paket | Lihat status dan masa aktif paket; tetapkan paket/masa aktif manual |
| Pengguna | Cari, ubah peran, hapus akun |
| Paket & harga | Editor harga, batas, uji coba, modul Pro, dan isi halaman harga |
| Pembayaran | Tab status, pencarian, rentang tanggal, lihat bukti, Setujui (aman dari klik ganda/serentak), Tolak (wajib beralasan) |
| Ekspor pembayaran | Excel (.xlsx) dan CSV dengan sel berawalan `=`/`+`/`-`/`@` dinetralkan |
| Pengaturan pembayaran | Gambar QRIS (isi berkas diperiksa, ≤ 1 MB), nama merchant, hingga 10 rekening, petunjuk, kode unik |
| Kesehatan & integrasi | Status server, database, penyimpanan, Google, SMTP, WhatsApp, AI, dan pembayaran |
| Pembersihan demo | Penghapusan data demo/ujian melalui tindakan eksplisit |

---

## 6. Alur Utama (Happy Path)

### 6.1 Onboarding Tim

1. Pemilik mendaftar dan membuat workspace.
2. Pemilik mengundang anggota melalui email (atau membagikan tautan undangan).
3. Anggota menerima undangan dan masuk ke workspace.
4. Pemilik membuat proyek pertama dan menambahkan tugas.
5. Tim berkolaborasi lewat komentar, @mention, dan lampiran.

### 6.2 Pelaksanaan Proyek

1. Tugas dibuat, ditetapkan penanggung jawab, dan diberi tenggat.
2. Pekerja melihat tugas di Tugas Saya dan mencatat waktu bila modul Time Tracking aktif.
3. Status tugas diperbarui; otomasi jika–maka berjalan sesuai aturan.
4. Proyek dipantau lewat dashboard, burndown, dan ringkasan.
5. Hasil diekspor ke CSV atau .ics bila dibutuhkan.

### 6.3 Penagihan Klien

1. Klien dan deal dicatat di CRM.
2. Invoice dibuat di modul Keuangan dengan profil perusahaan.
3. Invoice dikirim ke klien (atau dibagikan lewat portal klien bila tersedia).
4. Setelah dana masuk, pemilik menandai invoice lunas secara manual.

### 6.4 Langganan Rampung

1. Pemilik membuka Pengaturan → Kelola paket.
2. Memilih paket, melihat ringkasan pesanan, dan melakukan transfer ke QRIS/rekening platform.
3. Mengunggah bukti transfer.
4. Superadmin memverifikasi; setelah disetujui, paket aktif hingga masa berlaku.
5. Pemilik mengaktifkan modul yang diinginkan lewat Toko Modul.

---

## 7. Persyaratan Non-Fungsional

| Kategori | Persyaratan |
|---|---|
| Bahasa | Seluruh antarmuka dan pesan sistem berbahasa Indonesia |
| Integritas data | Tidak ada mode lokal atau data contoh; semua data berasal dari server setelah masuk |
| Keamanan akses | Peran dan batas paket ditegakkan di server, bukan hanya di antarmuka |
| Transparansi integrasi | Kegagalan/integrasi belum dikonfigurasi ditampilkan apa adanya (HTTP 503) |
| Sinkronisasi | Perubahan data tampil di perangkat lain; konflik dicegah dengan nomor revisi atomik |
| Pembatasan laju | Endpoint sensitif (login, kirim pesan, AI, checkout, verifikasi) dibatasi laju permintaan |
| Validasi berkas | Jenis, ukuran, dan isi berkas divalidasi sebelum disimpan |
| Proteksi ekspor | Sel berawalan `=`/`+`/`-`/`@` dinetralkan pada ekspor Excel/CSV |
| Pemulihan sandi | Tautan reset sekali pakai dan kedaluwarsa; email gagal tetap dilaporkan jujur |
| Pengujian | Pengujian otomatis mencakup alur inti dengan database terpisah |

---

## 8. Asumsi & Ketergantungan

- MySQL tersedia sebagai penyimpanan data (melalui Laragon atau kontainer Docker).
- Kredensial layanan luar bersifat opsional dan dapat diisi kemudian.
- Pembayaran paket dilakukan manual; platform tidak memproses dana secara otomatis.
- Superadmin pertama ditentukan melalui email terverifikasi Google atau peran langsung di database.
- Pengguna memiliki akses internet untuk sinkronisasi dan integrasi.
- WhatsApp Cloud API hanya dipakai untuk pesan teks bebas dalam jendela 24 jam Meta.

---

## 9. Batasan Saat Ini (Out of Scope)

- Notifikasi otomatis ke Slack/Discord saat tugas berubah (yang ada: uji kirim manual ke webhook resmi).
- Otomasi yang berjalan di browser pengguna; aksi WhatsApp hanya terkirim bila dipicu pemilik/admin.
- Pesan template WhatsApp yang disetujui Meta.
- Pembayaran otomatis / gateway pihak ketiga.
- Mode offline penuh dengan data contoh lokal.

---

## 10. Metrik Keberhasilan

| Metrik | Target |
|---|---|
| Adopsi fitur inti | Mayoritas workspace aktif memiliki minimal satu proyek dan tugas |
| Konversi paket | Workspace gratis yang aktif berpeluang naik ke Pro/Bisnis |
| Akurasi data | Ringkasan dan burndown sesuai data server tanpa angka rekaan |
| Kepercayaan integrasi | Status integrasi selalu sesuai kenyataan (tidak ada "palsu berhasil") |
| Efisiensi verifikasi | Antrean pembayaran diproses dengan aman dari klik ganda/serentak |

---

## 11. Glosarium

| Istilah | Arti |
|---|---|
| Workspace | Ruang kerja satu organisasi berisi anggota, proyek, dan data bisnis |
| Rev | Nomor revisi workspace untuk mendeteksi dan menyinkronkan perubahan |
| Modul | Fitur bisnis opsional (Time Tracking, CRM, Keuangan, SDM) |
| Toko Modul | Halaman untuk mengaktifkan modul yang tersedia dalam paket |
| Deal | Peluang penjualan pada pipeline CRM |
| Burndown | Grafik penurunan jumlah tugas yang tersisa terhadap waktu |
| Portal klien | Tautan publik baca-saja untuk klien |
| Superadmin | Pengelola platform, terpisah dari pengelola workspace |
| Manajer / Anggota / Penonton | Peran tingkat proyek (`project_members.role`): kelola proyek & anggota / kerjakan tugas / hanya baca |

---

## 12. Lampiran: Pemetaan Fitur ke Paket

| Fitur | Gratis | Pro | Bisnis | Enterprise |
|---|---|---|---|---|
| Anggota | 5 | 10 | 30 | Sesuai kesepakatan |
| Proyek aktif | 3 | Tanpa batas | Tanpa batas | Tanpa batas |
| Penyimpanan | 1 GB | Sesuai ketentuan | Sesuai ketentuan | Sesuai kesepakatan |
| Tugas, Kanban, List, Kalender, Timeline, Tabel, Docs | ✓ | ✓ | ✓ | ✓ |
| Komentar, @mention, lampiran, otomasi, burndown | ✓ | ✓ | ✓ | ✓ |
| Ekspor CSV & .ics | ✓ | ✓ | ✓ | ✓ |
| Portal klien | — | — | ✓ | ✓ |
| Modul bisnis | — | 1 modul | Semua | Semua |
| Integrasi, WhatsApp, AI, webhook | — | — | ✓ | ✓ |
| Uji coba Pro 14 hari | Sekali per workspace | — | — | — |

> **Catatan:** Nilai pada tabel di atas merupakan nilai bawaan. Superadmin dapat mengubah harga, batas, dan daftar modul Pro melalui Panel Superadmin.

---

## 13. Model Data & Relasi Tabel

Bab ini merangkum struktur tabel MySQL yang diturunkan dari fitur pada Bab 5. Semua tabel memakai `id BIGINT UNSIGNED AUTO_INCREMENT`, serta `created_at` dan `updated_at`, kecuali disebut lain.

### 13.1 Domain Identitas & Workspace

#### 13.1.1 RBAC & Platform Admin

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| permissions | code (PK, mis. `keuangan.manage`), page, category (view/manage/extra), label, description, position | 1–N ke role_permissions |
| roles | id, workspace_id → workspaces.id, key, name, description, is_owner, is_system, position | N–1 ke workspaces; 1–N ke role_permissions, workspace_members, workspace_invitations |
| role_permissions | role_id → roles.id, code → permissions.code (PK komposit) | Pivot N–N roles ↔ permissions |
| platform_admins | id, user_id (unik) → users.id, granted_by → users.id, granted_at, revoked_at, note | N–1 ke users; sumber kewenangan superadmin (menggantikan `users.is_superadmin`) |
| audit_events | id, workspace_id (nullable), actor_id → users.id, action, target_type, target_id, meta_json, ip, created_at | Jejak audit server-side (bukan koleksi `/sync`) |

`workspace_members.role_id → roles.id` dan `workspace_invitations.role_id → roles.id`; kolom enum `role` lama tinggal untuk masa transisi/backfill.

#### 13.1.2 Identitas & Workspace

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| users | id, name, email (unique), password_hash (nullable jika login Google), google_id, email_verified_at, is_superadmin (transisi; sumber kebenaran: platform_admins) | 1–N ke workspace_members, personal_access_tokens, notifications |
| workspaces | id, name, slug, owner_id → users.id, plan_id → plans.id, plan_expires_at, trial_used_at, rev (atomic), storage_used_bytes | N–1 ke users (owner), N–1 ke plans; 1–N ke hampir semua tabel ber-workspace_id |
| workspace_members | id, workspace_id → workspaces.id, user_id → users.id, role_id → roles.id, role (enum lama, transisi), joined_at | Pivot N–N antara users ↔ workspaces; unique (workspace_id, user_id) |
| workspace_invitations | id, workspace_id, email, role (enum lama), role_id → roles.id, token (unique), invited_by → users.id, expires_at, accepted_at | N–1 ke workspaces, users, roles |
| personal_access_tokens | id, user_id → users.id, name, token_hash, last_used_at, expires_at | N–1 ke users |
| password_reset_tokens | email (PK), token_hash, created_at, expires_at, used_at | Logis 1–1 ke users.email (tanpa FK keras) |

### 13.2 Domain Proyek & Tugas

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| projects | id, workspace_id, name, description, status (active/archived), owner_id → users.id (pembuat; selalu Manajer), start_date, due_date, template_id → project_templates.id (nullable), enable_epics, enable_sprints, board_swimlane, wip_limits_json | N–1 ke workspaces, users; 1–N ke tasks, project_members, docs, project_views, sprints, saved_filters, project_components, project_versions |
| project_members | id, project_id, user_id, role (ENUM `manager`/`member`/`viewer`, default `member`) | Pivot N–N projects ↔ users; unik (project_id, user_id) |
| project_views | id, project_id, type (kanban/list/backlog/calendar/timeline/table/docs), config_json, position | N–1 ke projects; config_json menyimpan filter terakhir termasuk savedFilterId |
| project_templates | id, workspace_id, name, structure_json, created_by | N–1 ke workspaces; 1–N ke projects |
| sprints | id, workspace_id, project_id, name, goal, start_date, end_date, status (planned/active/completed), created_by | N–1 ke projects; 1–N ke tasks (sprint_id) |
| saved_filters | id, workspace_id, project_id, name, query_json, is_shared, view_type (board/list), swimlane (nullable), created_by | N–1 ke projects; filter pribadi hanya pembuat & Manajer |
| project_components | id, workspace_id, project_id, name, description, lead_id → users.id | N–1 ke projects, users; 1–N ke tasks (component_id); soft delete |
| project_versions | id, workspace_id, project_id, name, description, status (unreleased/released/archived), start_date, release_date | N–1 ke projects; 1–N ke tasks (fix_version_id); soft delete |
| tasks | id, workspace_id, project_id, parent_task_id (self-FK, nullable untuk subtask), title, description, status, priority, assignee_id → users.id, due_date, position, completed_at, type (task/story/bug/epic), epic_id (self-FK Epic induk multi-level), sprint_id → sprints.id (nullable = Backlog), story_points DECIMAL(6,2), component_id → project_components.id, fix_version_id → project_versions.id | N–1 ke projects, users, sprints, project_components, project_versions; self-reference untuk subtask dan Epic; 1–N ke task_comments, task_attachments, time_entries, task_dependencies |
| task_labels | id, workspace_id, name, color | 1–N ke task_label_pivot |
| task_label_pivot | task_id, label_id | Pivot N–N tasks ↔ task_labels |
| task_dependencies | id, task_id, depends_on_task_id | Self-FK ke tasks (N–N) |
| task_comments | id, task_id, user_id, body, created_at | N–1 ke tasks, users; 1–N ke comment_mentions |
| comment_mentions | id, comment_id, mentioned_user_id | N–1 ke task_comments, users |
| task_attachments | id, workspace_id, task_id (nullable), project_id (nullable), uploaded_by, file_name, mime, size_bytes, storage_path | N–1 ke tasks/projects, users |
| automation_rules | id, workspace_id, project_id, name, trigger_type, condition_json, action_json, is_active, run_count, created_by | N–1 ke workspaces, projects, users; action_json `{action, value, actionValue?}`, condition_json `{projectId?, priority?, type?}` |

### 13.3 Domain Notifikasi & Sinkronisasi

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| notifications | id, workspace_id, user_id, type, object_type, object_id (polymorphic), message, read_at, created_at | N–1 ke users, workspaces (polymorphic ke objek sumber) |
| workspace_revs (opsional) | workspace_id (PK), rev, updated_at | 1–1 ke workspaces; dipakai polling 8 detik & WebSocket |

> **Catatan:** `rev` bisa disimpan langsung di `workspaces.rev`. Tabel terpisah hanya jika ingin histori.

### 13.4 Domain Modul Bisnis

#### 13.4.1 Time Tracking

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| time_entries | id, workspace_id, task_id (nullable), project_id (nullable), user_id, started_at, ended_at, duration_seconds, note, hourly_rate_snapshot, billable | N–1 ke workspaces, tasks, projects, users |
| workspace_rates | id, workspace_id, user_id (nullable = default), hourly_rate | N–1 ke workspaces, users |

#### 13.4.2 CRM

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| clients | id, workspace_id, company_name, contact_name, email, phone, status, total_deal_value (cache), created_by | N–1 ke workspaces; 1–N ke deals, invoices, projects (opsional) |
| deals | id, workspace_id, client_id, title, stage, value, status (open/won/lost), closed_at, owner_id | N–1 ke clients, workspaces, users |

#### 13.4.3 Keuangan

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| invoices | id, workspace_id, client_id, number (unique per workspace), issue_date, due_date, status (draft/sent/paid/overdue), subtotal, tax, total, notes, paid_at, created_by | N–1 ke clients, workspaces; 1–N ke invoice_items |
| invoice_items | id, invoice_id, description, qty, unit_price, amount | N–1 ke invoices |
| expenses | id, workspace_id, project_id (nullable), category, amount, date, note, created_by | N–1 ke workspaces, projects |
| budgets | id, workspace_id, project_id (nullable), amount, period_start, period_end | N–1 ke workspaces, projects |
| company_profiles | id, workspace_id, name, address, logo_path, tax_id, bank_info | 1–1 ke workspaces |
| invoice_reminders | id, invoice_id, sent_at, channel | N–1 ke invoices |

#### 13.4.4 SDM

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| employees | id, workspace_id, user_id (nullable), name, position, department, join_date, status | N–1 ke workspaces, users |
| leave_requests | id, workspace_id, employee_id, type, start_date, end_date, reason, status (pending/approved/rejected), approved_by | N–1 ke employees, users |

### 13.5 Domain Modul & Paket

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| modules | id, code (time_tracking/crm/finance/hr), name, description, is_active | 1–N ke workspace_modules, plan_modules |
| workspace_modules | id, workspace_id, module_id, enabled_at, enabled_by | Pivot N–N workspaces ↔ modules; unique (workspace_id, module_id) |
| plans | id, code (free/pro/business/enterprise), name, price_monthly, price_yearly, max_members, max_active_projects, storage_bytes, max_modules, features_json, is_active | 1–N ke workspaces, plan_modules, billing_orders |
| plan_modules | plan_id, module_id | Pivot N–N plans ↔ modules (modul yang diizinkan) |

### 13.6 Domain Penagihan & Pembayaran

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| billing_orders | id, workspace_id, plan_id, billing_cycle (monthly/yearly), months, base_amount, unique_code (1–999), total_amount, status (pending/approved/rejected/expired), expires_at, created_by | N–1 ke workspaces, plans, users; 1–1 ke payment_proofs |
| payment_proofs | id, order_id, file_path, mime, size_bytes, uploaded_by, verified_by → users.id, verified_at, rejection_reason | 1–1 ke billing_orders; N–1 ke users (pembeli & superadmin) |
| payment_settings | id (singleton), qris_image_path, merchant_name, instructions, unique_code_enabled | 1–N ke payment_bank_accounts |
| payment_bank_accounts | id, payment_settings_id, bank_name, account_number, account_holder, position | N–1 ke payment_settings |
| plan_price_history (opsional) | id, plan_id, changed_by, old_json, new_json, created_at | N–1 ke plans, users |

### 13.7 Domain Integrasi & Sistem

| Tabel | Kolom Kunci | Relasi |
|---|---|---|
| webhook_endpoints | id, workspace_id, url, secret, is_active, created_by | N–1 ke workspaces |
| webhook_deliveries (uji kirim) | id, endpoint_id, payload_json, response_status, sent_at | N–1 ke webhook_endpoints |
| integration_logs | id, workspace_id, provider (whatsapp/ai/smtp/google), status, message, created_at | N–1 ke workspaces |
| audit_logs | id, workspace_id (nullable), actor_id, action, object_type, object_id, meta_json, created_at | N–1 ke workspaces, users |
| system_settings | key (PK), value_json, updated_by, updated_at | — (singleton per key) |
