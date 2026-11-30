# ArchanaStock

Inventory dan laporan penjualan untuk Archana Caps.

## Tech Stack

- Next.js
- React
- Supabase Auth
- Supabase PostgreSQL
- Tailwind CSS

## Environment Variables

Untuk development gunakan worktree dan proyek Supabase staging tersendiri. Salin `.env.example` menjadi `.env.local` di worktree staging jika membutuhkan koneksi:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
ARCHANA_STAGING_SUPABASE_ORIGIN=https://your-staging-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

`SUPABASE_SERVICE_ROLE_KEY` hanya boleh dipasang di server environment seperti `.env.local` dan Vercel Environment Variables. Jangan expose key ini di frontend atau commit key asli ke Git.

## Database

`supabase/schema.sql` adalah bootstrap untuk proyek Supabase staging kosong. Untuk database yang sudah berisi transaksi, gunakan migrasi versi yang telah diuji atas salinan staging. Prosedur salinan terenkripsi dan restore ada di [rencana pemulihan](docs/ROLLBACK_PLAN.md).

## Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```
