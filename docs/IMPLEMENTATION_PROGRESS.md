# Progres implementasi

## P0 · 1 Desember 2026

- Worktree development dibuat dari f81e791. Bundle kode diverifikasi dan berhasil di-clone terpisah.
- Backup data bisnis dan byte objek bucket berhasil dibuat di luar Git atas persetujuan owner. Pemeriksaan kedua mencocokkan isi seluruh baris, jumlah baris serta versi objek. Seluruh bagian arsip dapat didekripsi dari disk dan lulus pemeriksaan SHA-256. Semua URL produk yang merujuk bucket ditemukan. Jumlah operasional disampaikan langsung kepada owner.
- Salinan ini mencakup isi aplikasi. Backup penuh PostgreSQL/Auth terkelola, pemulihan akun yang sesungguhnya, dan salinan pengaturan lokal browser masih perlu diverifikasi.
- Bootstrap staging dan guard environment sudah diuji. Tes sintetis mencakup gagal menimpa database lama, laporan keuangan dari data lawas, arsip yang dimodifikasi, serta ekstraksi tanpa menimpa direktori. Pengujian regresi aplikasi memakai worktree tanpa konfigurasi produksi.
- Tidak ada deploy, migrasi produksi, push Git atau pengujian aplikasi dengan kredensial produksi. Hanya alat backup baca yang memperoleh konfigurasi dari checkout operasional.

## Kelengkapan laporan inventory dan keuangan

GET hats dan expenses membaca per halaman dengan cursor UUID serta filter workspace pada setiap request. Data dikembalikan dalam urutan tanggal semula. Kegagalan di tengah pemuatan dilaporkan sebagai error. Regresi memakai 1.200 baris sintetis dan batas API tiruan 113 baris untuk menguji kondisi yang dapat memotong laporan lama. Rumus penjualan, HPP dan pembagian hasil tetap menggunakan implementasi existing.

## Prasyarat lingkungan

Supabase staging harus memiliki origin dan kunci sendiri. Untuk Shopee gunakan Test Partner ID 1256513, Test Partner Key, toko uji, kunci enkripsi khusus staging dan URL callback HTTPS staging yang telah didaftarkan. Redirect dalam brief mengarah ke domain produksi. Untuk Hermes dibutuhkan VPS, gateway privat, model dan token server-to-server. Status operasional integrasi tersebut belum teruji.
