# Isolasi Staging ARCHANA OS

Tujuan: aplikasi asli tetap memakai database produksi lama; development ARCHANA OS memakai project Supabase baru. Kedua lingkungan tidak saling menimpa.

## Prinsip
- Database produksi aplikasi asli **tidak pernah** ditargetkan dari worktree ini.
- Semua rahasia hanya di `.env.local` (diabaikan Git) dan environment Vercel Preview, bukan produksi.
- Guard `assertStagingEnvironment` di `next.config.ts` membandingkan URL target dengan origin yang dikonfigurasi (atau mengizinkan localhost). Guard ini bukan bukti isolasi: jika kedua variabel diisi dengan URL produksi, guard tetap akan lolos. Skrip lain dan lingkungan produksi tidak otomatis dilindungi guard ini.

## Checklist pengisian `.env.local`
Salin dari `.env.example`, lalu isi **hanya dari dashboard project Supabase baru**:

| Variabel | Sumber | Catatan |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Settings → API → Project URL | Harus persis `https://<ref-baru>.supabase.co` |
| `ARCHANA_STAGING_SUPABASE_ORIGIN` | Sama dengan di atas | Wajib sama persis; guard membandingkan origin |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Settings → API → anon/publishable key | Aman untuk klien |
| `SUPABASE_SERVICE_ROLE_KEY` | Settings → API → service role key | Hanya server; jangan pernah commit |

- Jangan isi kredensial Shopee produksi. Gunakan sandbox (`SHOPEE_ENV=sandbox`) dan kosongkan `SHOPEE_REDIRECT_URL` sampai domain preview terdaftar.
- `HERMES_ENABLED=false` dan kosongkan gateway/MCP sampai fase P7–P10.

## Verifikasi wajib sebelum migrasi apa pun
1. `assertStagingEnvironment` lulus: URL terdaftar sebagai staging atau localhost.
2. Origin di `.env.local` **berbeda** dari origin project produksi aplikasi asli.
3. Tidak ada secret produksi dalam Git (`git status` bersih dari `.env*`).
4. Migrasi hanya ke project baru; uji rollback di salinan staging terlebih dahulu.

## Batas yang belum terpenuhi
- Migrasi database belum diterapkan (menunggu verifikasi target).
- End-to-end masih membutuhkan kredensial uji dan domain callback sandbox.
