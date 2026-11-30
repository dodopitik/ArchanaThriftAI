# Pemulihan ArchanaStock

## Lokasi dan cakupan

Bundle Git dan direktori `archana-backups` berada di samping checkout operasional. Perintah backup membuat direktori baru untuk setiap eksekusi. Arsip berisi tabel hats dan expenses dengan semua kolom, enam kolom profil aplikasi, serta seluruh objek yang terdaftar dalam bucket product-images. Tautan eksternal hanya tersimpan sebagai URL. Gambar data URI ikut dalam baris inventaris. Auth credentials, sesi, konfigurasi proyek, skema tambahan dan riwayat persentase laba pada browser berada di luar cakupan arsip ini.

Setiap bagian dan manifest memakai AES-256-GCM dengan IV acak. File key.dpapi membungkus kunci arsip untuk profil Windows pembuatnya. **Untuk membuka arsip, perlukan profil Windows tersebut dan material pemulihan DPAPI-nya.** Menyalin folder ke komputer lain saja belum memastikan akses. Simpan arsip dan backup profil pada media yang dikelola owner.

## Memverifikasi dan mengekstrak secara offline

Dari worktree development dengan dependensi terpasang, gunakan path aktual folder arsip. Verifikasi hanya membaca. Ekstraksi opsional menghasilkan data bisnis terbuka di folder baru yang dimiliki owner. Perintah ini tidak menghubungi Supabase.

```powershell
npm.cmd run backup -- verify "E:\lokasi\arsip"
npm.cmd run backup -- extract "E:\lokasi\arsip" "E:\lokasi-privat\hasil-baru"
```

Manifest menyimpan asal proyek, waktu proses (UTC), jenis bagian, jumlah baris, nama objek Storage, ukuran dan SHA-256. Berkas hasil ekstraksi diberi nomor sesuai indeks nol pada manifest. Setiap bagian tabel adalah array JSON, dan setiap bagian foto memuat byte asli. Folder dengan akhiran .partial menandakan penyalinan belum selesai. Alat membandingkan dua pemindaian penuh tabel dan daftar revisi objek sebelum menerbitkan arsip. Ini merupakan pemeriksaan stabilitas selama ekspor API. Snapshot PostgreSQL dengan satu titik transaksi memerlukan dump database atau fasilitas backup terkelola.

Backup ulang manual memerlukan izin membaca sumber yang dipilih. Pilih tujuan privat di luar Git.

```powershell
npm.cmd run backup -- create "E:\lokasi\aplikasi\.env.local" "E:\lokasi\archana-backups"
```

## Latihan restore di staging

1. Pilih proyek staging kosong. Catat timestamp, origin dan checksum arsip serta versi aplikasi. Verifikasi dekripsi dan integritas seluruh bagian.
2. Pulihkan skema sesuai versi database asal dan identitas Auth dengan UUID yang sesuai. Jika hanya ada arsip aplikasi, siapkan pemetaan akun yang disetujui dan dokumentasikan perbedaan. Untuk proyek Supabase kosong baru, bootstrap Git mencakup tiga tabel aplikasi.
3. Muat hats AVAILABLE dan baris tanpa referensi dahulu, lalu baris dengan inventory_hat_id. Pertahankan PK, tanggal, jumlah nol dan null historis. Muat expenses dan profil setelah identitas Auth siap. Jangan menulis ulang histori berdasar nama atau kode.
4. Tempatkan setiap biner pada kunci objek aslinya di bucket staging. Untuk pengujian di host berbeda, arahkan referensi hasil restore ke bucket staging. Pertahankan data asli dalam arsip.
5. Bandingkan semua baris, relasi, jumlah unit, penjualan, nilai stok, total beban per jenis serta checksum foto. Jalankan supabase/checks/business-totals.sql pada snapshot staging. Simulasikan login dan laporan dengan akun uji. Riwayat pembagian laba memerlukan salinan khusus dari browser operasional.
6. Untuk regresi release, kembalikan deployment ke versi aplikasi sebelumnya setelah persetujuan owner. Pertahankan tabel tambahan dan data transaksi yang masuk setelah release. Untuk insiden produksi, tentukan titik pemulihan, selisih penjualan setelah snapshot, jendela operasional dan persetujuan owner terlebih dahulu.

Backup PostgreSQL terkelola memuat metadata Storage. Objek produk membutuhkan salinan terpisah. [Dokumentasi Supabase](https://supabase.com/docs/guides/platform/backups)
