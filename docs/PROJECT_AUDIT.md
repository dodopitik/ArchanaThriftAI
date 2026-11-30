# Audit ArchanaStock

1 Desember 2026 · Acuan kode `f81e791`. Folder aplikasi harian memakai konfigurasi Supabase aktif. Pengembangan memakai worktree `archana-os-development` di branch `development/archana-os`. Berkas environment lokal, cache Next, ekstensi editor, dan berkas lepas di checkout awal tidak disalin.

| Area | Kondisi pada awal audit |
| --- | --- |
| Aplikasi | Next 16.2.4, React 19.2.4, TypeScript, Tailwind 4, Supabase JS. Satu halaman klien mengelola login, dashboard, stok, penjualan/retur, nota cetak, laporan PDF melalui cetak browser, CSV, keuangan, konfigurasi dan pengguna. |
| Penyimpanan | Tiga tabel aplikasi pada skema Git, Supabase Auth, bucket `product-images`, serta riwayat pembagian laba di localStorage. URL gambar lama bisa berisi data gambar langsung. |
| Identitas produk | UUID baris inventaris stabil. Baris penjualan baru menyimpan UUID tersendiri dan referensi ke inventaris. Kode/nama bisa berulang. |
| Server | Lima route handler di `app/api`. Autentikasi memeriksa bearer token terhadap Supabase. Server memilih workspace dari metadata akun. Kunci service role melewati RLS. |
| Infrastruktur | Deploy Vercel disebut dalam brief. Repo berisi konfigurasi Next, tanpa konfigurasi worker, cron atau pipeline deployment khusus. Pengaturan dashboard Vercel, kebijakan aktif di Supabase, dan retensi backup otomatis belum diperiksa. |
| Pengujian awal | Ada regresi CSV dan umur stok. TypeScript lolos. ESLint melaporkan dua peringatan variabel tak terpakai. Belum ada pengujian RPC transaksi, staging Supabase, atau integrasi toko. |
| Risiko data | SQL lama menghapus kolom brand dan condition. Migrasi foto lama memakai service role dan menulis secara default. Penjualan serta retur melibatkan beberapa request dan kompensasi. Pengambilan daftar satu request berisiko terpotong saat data bertambah. |
| Struktur lain | `lib/` menampung klien serta perhitungan CSV, `scripts/` skrip foto dan tes, `supabase/` skema, `public/` logo dan aset UI. Dokumen keuangan dan audit terdahulu perlu dicocokkan dengan kode terbaru. |

## Bukti backup

Bundle Git `archanastock-source-f81e791.bundle` di sebelah folder kerja telah melewati `git bundle verify` dan percobaan clone lokal. Isinya riwayat commit sampai acuan audit. Bukti remote hanya berupa ref lokal `origin/main` pada commit yang sama.

Owner mengonfirmasi belum memiliki arsip data dan foto sendiri, lalu mengizinkan satu penyalinan lokal terenkripsi. Cakupan, prosedur verifikasi dan batas pemulihan tercatat dalam [rencana pemulihan](ROLLBACK_PLAN.md). Arsip dan data bisnis berada di luar Git. Verifikasi backup terkelola Supabase/PITR memerlukan akses dashboard terpisah.

## Perubahan pengembangan

SQL bootstrap sekarang dijalankan dalam satu transaksi dan berhenti bila tabel aplikasi sudah ada. Migrasi foto memakai lingkungan staging eksplisit dan simulasi secara default. Development/preview menolak URL Supabase eksternal yang tidak cocok dengan origin staging yang dipilih. Tes menggunakan PostgreSQL dalam memori dan data sintetis. Tidak ada migrasi atau deploy produksi dalam audit ini.
