# Keamanan dan isolasi

| Permukaan | Temuan audit lokal | Tindakan pengembangan |
| --- | --- | --- |
| Server dan RLS | Auth memeriksa token dan status INACTIVE. RLS hats/expenses pada skema menerima pemilik dan anggota dengan created_by sama. Service role melewatinya. | Scope setiap operasi pada workspace server. Uji penolakan lintas workspace, status dan role di staging. Bandingkan dengan policy live sebelum rollout. |
| Akun dan privilege | Admin dapat mengirim role dan mengedit akun owner dalam workspace. Lookup username tanpa login mengembalikan email dan mengungkap keberadaan akun. | Batasi perubahan owner, validasi role dan tambah rate limiting terpusat sebelum memperluas kapabilitas admin. |
| Stok dan laporan | Pembatasan koreksi bergantung pada field permintaan. Penghapusan inventaris memutus FK penjualan. Retur/penjualan belum atomik pada baseline. | Verifikasi baris target dan izin di server, lock baris untuk transaksi, rekonsiliasi atas histori lama. |
| Foto | Upload dibatasi 2 MB dan MIME deklaratif. Bucket memakai public URL. Referensi dapat dipakai oleh lebih dari satu baris. | Periksa isi/mime gambar, kepemilikan path dan referensi sebelum pembersihan. Cadangkan byte objek tersendiri. |
| Environment | Berkas .env.local checkout operasional diabaikan Git. Nama konfigurasi publik hanya untuk URL dan publishable key. | Siapkan service role, token, partner key dan kunci enkripsi melalui environment server. Jaga proyek staging terpisah. |
| Integrasi | Sandbox Shopee dan approval harus dibuktikan sebelum mutasi toko. | Validasi callback satu kali yang terikat owner/workspace, enkripsi token, redaksi query sensitif dan audit eksekusi. |
| AI | Data listing/pesan eksternal dapat berisi instruksi tak tepercaya. | Backend memvalidasi schema, RBAC, batas resource dan approval. Batasi egress serta tool dan hindari data pribadi dalam konteks model. |

Backup manual memiliki pembatasan HTTP khusus untuk pembacaan koleksi yang diizinkan dan penelusuran bucket. Enkripsi berlaku juga untuk manifest dan nama objek. Verifikasi arsip memakai kunci lokal Windows dan tidak memerlukan koneksi. Tetapkan ACL sistem Windows pada folder penyimpanan dan kelola pemulihan profil pengguna yang memegang kunci DPAPI.
