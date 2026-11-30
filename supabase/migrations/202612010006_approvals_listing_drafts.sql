-- P5/P11: auditable marketplace drafts and one-time approvals. Additive only.
begin;
create table public.listing_drafts (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references auth.users(id),
  mapping_id uuid not null references public.product_mappings(id), account_id uuid not null references public.marketplace_accounts(id),
  title text not null, price numeric not null check (price >= 0), stock integer not null check (stock >= 0), currency text not null default 'IDR',
  payload jsonb not null default '{}', status text not null default 'draft' check (status in ('draft','approved','executed','cancelled')),
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index listing_drafts_workspace on public.listing_drafts(workspace_id, created_at desc);
create table public.approvals (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references auth.users(id),
  resource_type text not null, resource_id uuid not null, payload_hash text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','consumed')),
  requested_by uuid not null, decided_by uuid, expires_at timestamptz not null, decided_at timestamptz,
  created_at timestamptz not null default now(), unique(resource_type, resource_id, payload_hash)
);
create index approvals_workspace on public.approvals(workspace_id, status, created_at desc);
alter table public.listing_drafts enable row level security; alter table public.approvals enable row level security;
revoke all on public.listing_drafts, public.approvals from public, anon, authenticated;
grant select, insert, update on public.listing_drafts to service_role;
grant select, insert, update on public.approvals to service_role;
commit;
