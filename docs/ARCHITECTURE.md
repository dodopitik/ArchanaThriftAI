# Arsitektur

Browser menjalankan `app/page.tsx` dan Supabase Auth. Untuk data bisnis, browser mengirim bearer token ke Next.js Route Handlers. Server memeriksa token dan workspace, lalu membaca/menulis Supabase PostgreSQL atau Storage. Mode demo tersedia ketika konfigurasi Supabase kosong.

| Lapisan | Tanggung jawab dan batas |
| --- | --- |
| UI | Navigasi, stok, penjualan, laporan dan filter. Otorisasi mutasi ditegakkan kembali di server. |
| Next.js di Vercel | Verifikasi pengguna, validasi input, proyeksi baca, pembuatan draft/approval. Endpoint callback server-only. |
| PostgreSQL | Inventaris fisik, penjualan, pengeluaran dan profil existing. Rancangan transaksi berikutnya memakai RPC atomik, kunci idempotensi dan outbox dalam transaksi yang sama. |
| Marketplace | Akun/toko scoped per workspace, listing terpisah dari produk fisik. Token sandbox terenkripsi dan akses per izin. Settlement disimpan terpisah dari penjualan manual. |
| Worker terpisah (rencana) | Mengambil job dengan lease, backoff terbatas, deduplikasi dan verifikasi hasil. Satu penjualan dapat memicu banyak job kanal. |
| Hermes dan MCP (rencana) | Gateway privat di VPS. Agent hanya memperoleh tool sesuai role melalui MCP, dengan batas biaya, audit, dan approval terikat payload. Parameter provider/model dari konfigurasi. |

Pemisahan data uji dilakukan melalui worktree dan proyek Supabase khusus. Build Next memasukkan variabel publik ke bundle, sehingga build staging dibuat dengan konfigurasi staging tersendiri. Hanya server memegang service role dan kunci partner. Fitur integrasi memerlukan bukti respons API serta izin toko sebelum diaktifkan.

[Dokumentasi Hermes Agent](https://hermes-agent.nousresearch.com/docs)
