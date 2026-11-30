# Progres implementasi

## P0 · 1 Desember 2026

- Worktree development dibuat dari f81e791. Bundle kode diverifikasi dan berhasil di-clone terpisah.
- Backup data bisnis dan byte objek bucket berhasil dibuat di luar Git atas persetujuan owner. Pemeriksaan kedua mencocokkan isi seluruh baris, jumlah baris serta versi objek. Seluruh bagian arsip dapat didekripsi dari disk dan lulus pemeriksaan SHA-256. Semua URL produk yang merujuk bucket ditemukan. Jumlah operasional disampaikan langsung kepada owner.
- Salinan ini mencakup isi aplikasi. Backup penuh PostgreSQL/Auth terkelola, pemulihan akun yang sesungguhnya, dan salinan pengaturan lokal browser masih perlu diverifikasi.
- Bootstrap staging dan guard environment sudah diuji. Tes sintetis mencakup gagal menimpa database lama, laporan keuangan dari data lawas, arsip yang dimodifikasi, serta ekstraksi tanpa menimpa direktori. Pengujian regresi aplikasi memakai worktree tanpa konfigurasi produksi.
- Tidak ada deploy, migrasi produksi, push Git atau pengujian aplikasi dengan kredensial produksi. Hanya alat backup baca yang memperoleh konfigurasi dari checkout operasional.

## Kelengkapan laporan inventory dan keuangan

GET hats dan expenses membaca per halaman dengan cursor UUID serta filter workspace pada setiap request. Data dikembalikan dalam urutan tanggal semula. Kegagalan di tengah pemuatan dilaporkan sebagai error. Regresi memakai 1.200 baris sintetis dan batas API tiruan 113 baris untuk menguji kondisi yang dapat memotong laporan lama. Rumus penjualan, HPP dan pembagian hasil tetap menggunakan implementasi existing.

## P1 · Shopee sandbox

Klien HMAC, pertukaran code, refresh dengan penguncian, penyimpanan token terenkripsi, callback satu kali, halaman penghubungan owner, pemeriksaan shop info, cooldown dan log hasil sudah tersedia di branch development. Host dan parameter diambil dari dokumentasi resmi yang dirender di browser. Tes lokal memakai data sintetis, API tiruan dan PostgreSQL dalam memori. Migrasi aditif hanya diuji di memori. Uji end-to-end dengan akun/toko sandbox, paginasi produk dan aktivasi integrasi lanjutan masih menunggu staging. Lihat [panduan Shopee](SHOPEE_SANDBOX.md).

## Prasyarat lingkungan

Supabase staging harus memiliki origin dan kunci sendiri. Untuk Shopee gunakan Test Partner ID 1256513, Test Partner Key, toko uji, kunci enkripsi khusus staging dan URL callback HTTPS staging yang telah didaftarkan. Redirect dalam brief mengarah ke domain produksi. Untuk Hermes dibutuhkan VPS, gateway privat, model dan token server-to-server. Status operasional integrasi tersebut belum teruji.

## P4 · Sinkronisasi stok dan order (jalur paralel)

Order marketplace diimpor lewat `api/shopee/orders` menggunakan klien `orders`/`orderDetail` dengan paginasi cursor dan validasi respons. Ingestion per order dilakukan atomik lewat RPC `ingest_marketplace_order` — parent dan item commit atau rollback bersama dalam satu transaksi, dan re-import idempotent lewat upsert pada `(account_id, order_sn)` sehingga tidak ada duplikasi. Impor produk P2 diperbaiki: refresh kini upsert-in-place (mempertahankan ID listing dan mapping terkonfirmasi), hanya listing yang hilang yang dihapus sehingga mapping ikut cascade by design. Stok marketplace dicatat di jalur terpisah yang **tidak pernah menyentuh `hats`, profit, atau HPP existing**: `stock_reservations` menahan unit terhadap mapping terkonfirmasi, `stock_movements` audit append-only, dan trigger `enqueue_stock_sync` mengisi `sync_jobs` untuk worker/rekonsiliasi. RPC `reserve_stock`/`release_stock` transaksional dan idempotent. Return/cancellation tidak mengembalikan stok otomatis; mutasi eksternal tetap memerlukan approval. Worker pemroses `sync_jobs` dan rekonsiliasi terjadwal masih menunggu lingkungan staging.

## P3 · Intelligent product mapping

Tabel `product_mappings` mengikat `hats.id` UUID inventory sebagai identitas master ke listing marketplace; nama produk tidak pernah dipakai sebagai kunci. Unique constraints mencegah satu inventory atau satu listing dipetakan dua kali, dan satu pasangan account/item tetap unik. Skor kemiripan di `lib/mapping.ts` dihitung murni dari sinyal nyata (kode SKU, kemiripan nama Jaccard, jarak edit nama, rasio harga) — bukan angka dummy. Route `api/shopee/mapping` menampilkan listing belum dipetakan beserta kandidat berperingkat dan menyimpan konfirmasi/penolakan owner; konfirmasi divalidasi di sisi server dan dicatat pada `product_mapping_events`. UI menampilkan perbandingan produk berdampingan dengan skor tiap sinyal, tombol Konfirmasi dan Tolak. Produk belum terverifikasi tidak dipakai untuk otomatisasi harga/stok. Migrasi `202612010003_product_mapping.sql` bersifat aditif. Pencocokan perceptual image hash dan AI Vision masih menunggu.

## P2 · Marketplace overview dan impor produk

Tabel `marketplace_listings` menyimpan snapshot katalog Shopee per akun sandbox. Klien `get_item_list` dan `get_item_base_info` dipanggil dengan paginasi, batas 100 halaman dan validasi respons. Route `api/shopee/overview` mengagregasi metrik nyata (toko, listing aktif/nonaktif, jumlah belum dipetakan, log API, waktu sinkronisasi terakhir) dari database. Route `api/shopee/items` menampilkan snapshot dan mengimpor katalog dari akun sandbox terotorisasi; refresh token memakai penguncian yang sama dengan pemeriksaan koneksi. Panel Marketplace kini menampilkan kartu ringkasan, tombol Impor produk per toko dan tabel produk hasil impor. Metrik pendapatan dan biaya marketplace masih kosong dan ditandai `null` hingga modul order/settlement diaktifkan. Migrasi `202612010002_shopee_products.sql` bersifat aditif. Verifikasi permission produk/order sandbox nyata, import dari toko uji dan impor internasional masih menunggu lingkungan staging.

## P11 · Approval Center UI (backend sudah ada sebelumnya)

Halaman Approval Center kini tersedia di dashboard (`app/approvals-panel.tsx`, view baru `approvals` pada `app/page.tsx`). Panel ini memakai route `/api/approvals` existing yang menegakkan keputusan hanya oleh owner, satu kali pakai, anti-tamper via `payload_hash`, serta penolakan otomatis bila kedaluwarsa. UI menampilkan daftar permintaan (status, jenis resource, hash, waktu dibuat/kedaluwarsa/diputuskan), menyaring permintaan yang masih menunggu dan belum kedaluwarsa untuk tombol Setujui/Tolak, serta memuat ulang setelah keputusan. Seluruh validasi otorisasi tetap di backend; UI tidak mengeksekusi operasi apa pun sendiri. Migrasi `202612010006_approvals_listing_drafts.sql` (tabel `approvals` + `listing_drafts`) tetap menjadi prasyarat dan belum diterapkan di staging.


## AI Office · Arka read-only (P1–P3 awal)

Menu **AI Office** kini ada di sidebar (`app/ai-office-panel.tsx`, view `ai`). Backend: `app/api/ai/status|chat|tasks`, pustaka `lib/ai/*` (`provider.ts`, `tools.ts`, `run.ts`, `arka.ts`, `safety.ts`), dan migrasi aditif `202612010008_ai_office.sql` (8 tabel `ai_*`, RLS aktif, hanya `service_role`, log aktivitas append-only).

**Jujur soal status:** runtime ditentukan dari env server. Hermes Gateway dipakai bila `HERMES_ENABLED=true` + `HERMES_API_URL` + `HERMES_API_KEY` (API server OpenAI-compatible Hermes, default `http://127.0.0.1:8642/v1`, auth `Bearer API_SERVER_KEY`, sesi via header `X-Hermes-Session-Id`, sesuai dokumentasi resmi). Alternatifnya provider OpenAI-compatible (`AI_PROVIDER_API_KEY`/`OPENAI_API_KEY`, `AI_PROVIDER_BASE_URL`, `AI_DEFAULT_MODEL`). Tanpa keduanya UI menampilkan **Not Configured** dan route chat menolak (503) sebelum menyimpan apa pun; tidak ada respons AI palsu. Base URL divalidasi SSRF guard (https saja, host internal/private/link-local diblokir, tanpa kredensial di URL, redirect ditolak).

**Arka** punya 12 tool baca (overview, inventory, penjualan, profit, cashflow, pengeluaran, umur stok, slow-moving, merek, job sinkronisasi gagal, cari produk, detail produk). Semua angka dihitung deterministik di backend dari tabel `hats`/`expenses`/`sync_jobs` yang sama dengan laporan existing; `get_product_detail` tidak membocorkan `user_id` atau path gambar. Izin tool ditegakkan di server (allow-list per agent), bukan hanya system prompt; tool di luar allow-list ditolak dan dicatat. Tidak ada tool tulis: perubahan harga/stok/listing tetap lewat Approval Center. Percakapan, task, eksekusi tool, dan usage tersimpan persisten; jawaban asisten hanya disimpan bila runtime benar-benar mengembalikannya (task gagal tidak membuat balasan). Iterasi tool dibatasi 4, riwayat 20 pesan, pesan 4000 karakter.

**Belum ada / blocker:** (1) migrasi 0001–0008 belum diterapkan di staging (`supabase/0000_all_migrations.sql` sudah mencakup 0008); (2) Hermes Gateway belum dipasang di VPS dan belum ada API key provider, jadi chat belum dapat diuji end-to-end terhadap model nyata; (3) streaming, MCP server, markdown/chart, pencarian percakapan di UI, regenerate/stop task, empat agent lain, knowledge base, automation, dan halaman AI Usage/Settings belum dibangun. Eksekusi saat ini sinkron per request (batas 60 dtk) — worker persisten untuk pekerjaan panjang menunggu fase P4/Hermes.

Pengujian: `scripts/ai-office.test.ts` (6 test: SSRF guard, not_configured, kalkulasi deterministik, tanpa kebocoran field, kegagalan provider tanpa balasan palsu, penolakan tool di luar allow-list) — total 36/36 lulus bersama lint, typecheck, dan build.

