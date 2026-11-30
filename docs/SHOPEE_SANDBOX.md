# Otorisasi Shopee Sandbox

Pemilik workspace mengakses menu Marketplace pada branch development. Tanpa konfigurasi staging, UI menampilkan status belum dikonfigurasi. Akun yang selesai memberikan izin tampil sebagai menunggu pemeriksaan. Tombol Periksa koneksi membaca informasi toko lewat API. Status diturunkan dari hasil aktual.

## Persiapan staging

1. Siapkan Supabase staging dengan Auth owner uji dan proyek Vercel preview terpisah. Target Supabase harus cocok dengan ARCHANA_STAGING_SUPABASE_ORIGIN. Gunakan autentikasi uji khusus staging.
2. Terapkan migrasi aditif `supabase/migrations/202612010001_shopee_sandbox.sql` melalui proses staging. Tiga tabel baru memiliki RLS dan akses backend. Tidak ada perubahan pada tabel inventaris, transaksi, pengeluaran, atau profil lama.
3. Di Shopee Console daftarkan domain HTTPS staging sebagai Test Redirect URL Domain. Set SHOPEE_REDIRECT_URL ke path /api/shopee/callback pada domain yang sama. Hanya domain aplikasi produksi yang disebutkan dalam brief, sehingga callback staging perlu didaftarkan tersendiri.
4. Isi konfigurasi server dalam .env.example memakai Test Partner ID, Test Partner Key dan kunci enkripsi acak 32 byte dalam base64. Simpan kunci dalam secret manager staging. Perubahan kunci memerlukan re-enkripsi atau otorisasi ulang.
5. Sebagai pemilik workspace, hubungkan toko uji. Setelah kembali, jalankan pemeriksaan koneksi. Periksa kesesuaian shop ID, nama, status dan waktu. Izin shop info yang ditolak ditampilkan di daftar toko. Izin produk/order perlu diuji terpisah untuk tiap modul.

## Kontrak API

Panduan resmi mencantumkan halaman otorisasi Global Sandbox pada `https://open.sandbox.test-stable.shopee.com/auth` dengan partner_id, auth_type=seller, redirect_uri, response_type=code dan state. Klien kemudian menandatangani API publik dan shop API menggunakan HMAC-SHA256. Origin API Global Sandbox untuk token dan shop info adalah `https://openplatform.sandbox.test-stable.shopee.sg`. [Otorisasi Shopee](https://open.shopee.com/developer-guide/20) · [Get access token](https://open.shopee.com/documents/v2/v2.public.get_access_token?module=104&type=1) · [Refresh token](https://open.shopee.com/documents/v2/v2.public.refresh_access_token?module=104&type=1) · [Get shop info](https://open.shopee.com/documents/v2/v2.shop.get_shop_info?module=92&type=1)

Token dipertukarkan pada server, disimpan terenkripsi dengan pengikatan ke partner/workspace/toko dan hanya digunakan pada host sandbox. Callback mengonsumsi state berumur 10 menit satu kali dan memerlukan cookie browser yang sama. Akses owner divalidasi kembali pada callback. Cooldown 15 detik berlaku untuk penerbitan link dan pemeriksaan koneksi per akun.

Pemeriksaan melakukan refresh ketika masa akses mendekati akhir. Jika respons rotasi token hilang, hubungkan ulang untuk mendapatkan pasangan baru. API baca memakai timeout dan percobaan ulang terbatas. Catatan aktivitas menyimpan kategori hasil. Konfigurasikan redaksi parameter code, state, token dan signature pada sistem logging staging/proxy.

Rollback pengujian dengan mengosongkan SHOPEE_ENV di staging dan menonaktifkan preview. Pertahankan tabel akun/log untuk audit. Verifikasi otorisasi toko uji, paginasi impor katalog, order, webhook dan sinkronisasi nyata masih memerlukan lingkungan staging beserta permission yang disetujui.
