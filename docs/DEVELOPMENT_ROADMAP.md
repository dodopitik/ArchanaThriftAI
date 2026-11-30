# Roadmap Archana OS

| Prioritas | Perubahan dan jalur file | Kriteria untuk mengaktifkan |
| --- | --- | --- |
| P0 | Audit docs/, backup lokal scripts/backup/, bootstrap supabase/schema.sql, isolasi next.config.ts. | Dekripsi arsip, bukti kesesuaian isi dan batas pemulihan. |
| P1 | Klien Shopee di lib/shopee/, route app/api/shopee/, penyimpanan token server. | Sandbox, domain callback staging yang terdaftar, Test Partner Key, akun uji, otorisasi terikat pemilik dan refresh teruji. |
| P2 | Marketplace pada dashboard, akun/listing/order per workspace. | Impor paginasi, izin per endpoint, status serta pendapatan bersumber data nyata. |
| P3 | Kandidat dan konfirmasi mapping berbasis UUID dan identitas listing/variasi. | Skor dari data nyata, uji duplikasi dan persetujuan owner. |
| P4 | RPC transaksi, reservasi, stock movements, outbox, worker, rekonsiliasi. | Uji retry, concurrency, duplikasi dan lifecycle order. |
| P5 | Draft listing, harga dan pratinjau. | Approval backend berumur, terikat payload dan hanya bisa dieksekusi sekali sebelum operasi eksternal. |
| P6 | Analitik keuangan berdasarkan definisi laporan existing, settlement dan fee terpisah. | Bandingkan penjualan lama/baru, HPP, retur dan pengeluaran. |
| P7 | MCP terautentikasi dengan schema, scope dan audit. | Pengujian penolakan role dan akses lintas workspace serta idempotensi. |
| P8 | Gateway Hermes di layanan VPS terpisah. | Versi terpasang, gateway berautentikasi, HTTPS, restart, anggaran model dan isolasi jaringan. |
| P9–P10 | AI Office, profil ARKA/TARA/GANA/RAKA/NARA, riwayat dan status nyata. | Gateway tervalidasi, pembatasan tool oleh backend, status Not Configured saat belum dipasang. |
| P11 | Approval Center dan automation dengan zona Asia/Jakarta. | Penjadwalan persisten, retry terbatas dan histori eksekusi. |
| P12 | Multi-store, mata uang dan kas settlement per negara. | Verifikasi entitlement Shopee Flexi per pasar, kurs dan biaya aktual. |
| P13 | Regresi lintas modul dan dokumentasi pemulihan/deployment. | Lint, typecheck, build, tes, verifikasi staging dan persetujuan release produksi. |

Dependensi tambahan P0 ialah PGlite khusus pengujian PostgreSQL lokal. Backup memakai Node crypto, DPAPI Windows dan Supabase JS yang sudah terpasang. Modul berikutnya memilih SDK MCP/validator sesuai versi Hermes dan kontrak yang bisa diuji. Konfigurasi manual dan status integrasi tercatat di IMPLEMENTATION_PROGRESS.md.
