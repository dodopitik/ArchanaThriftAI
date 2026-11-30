# Skema dan histori bisnis

Sumber definisi adalah `supabase/schema.sql` pada Git. DDL live, grant, trigger, ekstensi tambahan, serta konfigurasi RLS dan bucket produksi perlu diverifikasi tersendiri. Backup aplikasi dibatasi pada koleksi yang disetujui.

| Tabel | Identitas dan relasi | Data yang perlu dipertahankan |
| --- | --- | --- |
| `hats` | `id` UUID PK, `user_id → auth.users.id` cascade, `inventory_hat_id → hats.id` set null | Kode, nama, HPP/unit, jumlah, status, harga jual, kanal, tanggal beli/jual, URL atau isi gambar, waktu pembuatan. |
| `expenses` | `id` UUID PK, `user_id → auth.users.id` cascade | Uraian, jumlah rupiah, jenis, tanggal transaksi, waktu pembuatan. Jenis yang digunakan ialah operational, owner_draw, owner_capital, savings_deposit dan savings_withdraw. |
| `user_profiles` | PK UUID, `auth_user_id` unik, `workspace_owner_id` ke Auth, username unik | Pemetaan login dan workspace beserta waktu buat/perbarui. |
| `auth.users` | Dikelola Supabase Auth | Menentukan identitas pemilik. Pemulihan ke lingkungan baru membutuhkan pemetaan UUID yang benar. |
| Storage | Bucket `product-images`, kunci objek biasanya diawali UUID workspace | Banyak baris inventaris/penjualan dapat merujuk foto yang sama. Arsip memelihara nama objek asli dan isi biner. |

Satu baris SOLD mewakili satu unit meskipun kuantitasnya nol. Penjualan lama dapat tidak memiliki `inventory_hat_id`. Jumlah unit tersedia merupakan penjumlahan `stock_quantity` pada AVAILABLE. Omzet merupakan jumlah harga jual SOLD. HPP terjual merupakan jumlah HPP satuan SOLD. Laba kotor adalah selisih keduanya, dan laba bersih pada dasbor mengurangi beban operational. Setoran/tarikan tabungan dan talangan owner memiliki perhitungan tersendiri. Persentase pembagian laba historis berasal dari penyimpanan browser.

P0 tidak membutuhkan perubahan skema database aktif. `supabase/checks/business-totals.sql` menghitung agregat per workspace dalam transaksi baca untuk pemeriksaan hasil restore. Untuk fase berikutnya, kaitkan akun marketplace, listing, mapping, job, order dan settlement lewat FK baru. Gunakan identitas listing unik per workspace/platform/toko/item/varian, termasuk varian kosong. Pelihara baris SOLD lama dan uji kandidat migrasi atas salinan staging sebelum rollout.
