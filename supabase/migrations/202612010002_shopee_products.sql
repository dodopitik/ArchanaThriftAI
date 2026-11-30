-- Apply in a separate staging project after its legacy schema has been verified.
-- P2: marketplace product listings imported from the Shopee sandbox per connected account.
begin;

create table public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  account_id uuid not null references public.marketplace_accounts(id) on delete cascade,
  item_id text not null check (item_id ~ '^[1-9][0-9]*$'),
  item_name text,
  item_sku text,
  item_status text not null default 'NORMAL',
  price numeric,
  currency text,
  stock integer,
  synced_at timestamptz not null default now(),
  unique (account_id, item_id)
);
create index marketplace_listings_workspace on public.marketplace_listings(workspace_id);
create index marketplace_listings_account on public.marketplace_listings(account_id);

alter table public.marketplace_listings enable row level security;
revoke all on public.marketplace_listings from public, anon, authenticated;
grant select, insert, update, delete on public.marketplace_listings to service_role;

commit;
