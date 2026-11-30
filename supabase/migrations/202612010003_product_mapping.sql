-- Apply in a separate staging project after its legacy schema has been verified.
-- P3: verified product mappings between inventory items and marketplace listings.
-- Master identity of a physical product is its inventory hats.id UUID; names are not used as keys.
begin;

create table public.product_mappings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  inventory_id uuid not null references public.hats(id) on delete cascade,
  account_id uuid not null references public.marketplace_accounts(id) on delete cascade,
  listing_id uuid not null references public.marketplace_listings(id) on delete cascade,
  item_id text not null,
  model_id text,
  seller_sku text,
  listing_name text,
  mapping_status text not null default 'confirmed'
    check (mapping_status in ('confirmed','rejected')),
  mapping_confidence numeric not null default 0,
  confirmed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (inventory_id),
  unique (listing_id),
  unique (account_id, item_id)
);
create index product_mappings_workspace on public.product_mappings(workspace_id);
create index product_mappings_inventory on public.product_mappings(inventory_id);

create table public.product_mapping_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  inventory_id uuid,
  listing_id uuid,
  action text not null,
  confidence numeric,
  created_at timestamptz not null default now()
);
create index product_mapping_events_workspace on public.product_mapping_events(workspace_id, created_at desc);

alter table public.product_mappings enable row level security;
alter table public.product_mapping_events enable row level security;
revoke all on public.product_mappings, public.product_mapping_events from public, anon, authenticated;
grant select, insert, update, delete on public.product_mappings to service_role;
grant select, insert on public.product_mapping_events to service_role;

commit;
