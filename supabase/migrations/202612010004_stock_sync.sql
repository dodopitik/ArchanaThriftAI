-- Apply in a separate staging project after its legacy schema has been verified.
-- P4: parallel stock synchronization and marketplace order ingestion. These tables
-- never alter the existing hats sales, profit or HPP calculation logic.
begin;

create table public.marketplace_orders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  account_id uuid not null references public.marketplace_accounts(id) on delete cascade,
  order_sn text not null,
  order_status text,
  total_amount numeric,
  currency text,
  buyer_username text,
  pay_time timestamptz,
  raw_status text,
  synced_at timestamptz not null default now(),
  unique (account_id, order_sn)
);
create index marketplace_orders_workspace on public.marketplace_orders(workspace_id);
create index marketplace_orders_account on public.marketplace_orders(account_id);

create table public.marketplace_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.marketplace_orders(id) on delete cascade,
  item_id text,
  model_id text,
  item_name text,
  model_sku text,
  quantity integer not null default 1 check (quantity > 0),
  price numeric,
  unique (order_id, item_id, model_id)
);

-- Stock reservations hold quantity against a confirmed mapping while an order awaits
-- fulfillment. Parallel lane only: they never touch hats or its profit/HPP logic.
create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  order_id uuid not null references public.marketplace_orders(id) on delete cascade,
  mapping_id uuid not null references public.product_mappings(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  status text not null default 'active' check (status in ('active','fulfilled','released')),
  reserved_at timestamptz not null default now(),
  released_at timestamptz,
  unique (order_id, mapping_id)
);
create index stock_reservations_workspace on public.stock_reservations(workspace_id);
create index stock_reservations_mapping on public.stock_reservations(mapping_id) where status = 'active';

-- Append-only audit trail of reservation/release decisions. Never updated or deleted.
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  mapping_id uuid references public.product_mappings(id) on delete set null,
  order_id uuid references public.marketplace_orders(id) on delete set null,
  change integer not null check (change <> 0),
  reason text not null check (reason in ('reserved','released','fulfilled','adjustment')),
  ref text,
  created_at timestamptz not null default now()
);
create index stock_movements_workspace on public.stock_movements(workspace_id, created_at desc);

-- Persistent job queue for stock/order synchronization with retry tracking.
create table public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  kind text not null check (kind in ('stock_push','order_pull','reconcile')),
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending','processing','done','failed','dead')),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  run_at timestamptz not null default now(),
  last_error text,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sync_jobs_status_run on public.sync_jobs(status, run_at) where status in ('pending','failed');
create index sync_jobs_workspace on public.sync_jobs(workspace_id);

alter table public.marketplace_orders enable row level security;
alter table public.marketplace_order_items enable row level security;
alter table public.stock_reservations enable row level security;
alter table public.stock_movements enable row level security;
alter table public.sync_jobs enable row level security;
revoke all on public.marketplace_orders, public.marketplace_order_items, public.stock_reservations,
  public.stock_movements, public.sync_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.marketplace_orders, public.marketplace_order_items,
  public.stock_reservations, public.sync_jobs to service_role;
-- stock_movements is append-only: no update or delete rights for anyone.
grant select, insert on public.stock_movements to service_role;

-- Ingest an order snapshot atomically: parent row + item rows commit or roll back together.
create function public.ingest_marketplace_order(
  p_workspace uuid, p_account uuid, p_order_sn text, p_status text,
  p_total numeric, p_currency text, p_buyer text, p_pay_time timestamptz,
  p_items jsonb
) returns uuid language plpgsql set search_path = '' as $$
declare
  order_id uuid;
begin
  insert into public.marketplace_orders (workspace_id, account_id, order_sn, order_status,
    total_amount, currency, buyer_username, pay_time)
  values (p_workspace, p_account, p_order_sn, p_status, p_total, p_currency, p_buyer, p_pay_time)
  on conflict (account_id, order_sn) do update set order_status = excluded.order_status,
    total_amount = excluded.total_amount, synced_at = now()
  returning id into order_id;
  delete from public.marketplace_order_items where public.marketplace_order_items.order_id = order_id;
  insert into public.marketplace_order_items (order_id, item_id, model_id, item_name, model_sku, quantity, price)
  select order_id,
    nullif(item.value ->> 'item_id', ''), nullif(item.value ->> 'model_id', ''),
    nullif(item.value ->> 'item_name', ''), nullif(item.value ->> 'model_sku', ''),
    greatest(1, coalesce((item.value ->> 'quantity')::integer, 1)),
    nullif(item.value ->> 'price', '')::numeric
  from jsonb_array_elements(p_items) as item(value);
  return order_id;
end;
$$;

-- Reserve stock against a confirmed mapping for an order, recording an audit movement.
create function public.reserve_stock(
  p_workspace uuid, p_mapping uuid, p_order uuid, p_qty integer
) returns uuid language plpgsql set search_path = '' as $$
declare
  reservation_id uuid;
begin
  if p_qty is null or p_qty < 1 then
    raise exception 'quantity must be positive' using errcode = '22023';
  end if;
  insert into public.stock_reservations (workspace_id, order_id, mapping_id, quantity)
  values (p_workspace, p_order, p_mapping, p_qty)
  on conflict (order_id, mapping_id) do nothing
  returning id into reservation_id;
  if reservation_id is not null then
    insert into public.stock_movements (workspace_id, mapping_id, order_id, change, reason, ref)
    values (p_workspace, p_mapping, p_order, -p_qty, 'reserved', null);
  end if;
  return reservation_id;
end;
$$;

-- Release a reservation (cancellation/manual release), restoring held quantity in the audit trail.
create function public.release_stock(p_reservation uuid) returns boolean language plpgsql set search_path = '' as $$
begin
  update public.stock_reservations set status = 'released', released_at = now()
  where id = p_reservation and status = 'active';
  if found then
    insert into public.stock_movements (workspace_id, mapping_id, order_id, change, reason, ref)
    select workspace_id, mapping_id, order_id, quantity, 'released', null
    from public.stock_reservations where id = p_reservation;
    return true;
  end if;
  return false;
end;
$$;

revoke all on function public.ingest_marketplace_order(uuid,uuid,text,text,numeric,text,text,timestamptz,jsonb) from public, anon, authenticated;
revoke all on function public.reserve_stock(uuid,uuid,uuid,integer) from public, anon, authenticated;
revoke all on function public.release_stock(uuid) from public, anon, authenticated;
grant execute on function public.ingest_marketplace_order(uuid,uuid,text,text,numeric,text,text,timestamptz,jsonb) to service_role;
grant execute on function public.reserve_stock(uuid,uuid,uuid,integer) to service_role;
grant execute on function public.release_stock(uuid) to service_role;

commit;
