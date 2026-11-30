-- ============================================================================
-- ARCHANA OS staging bootstrap: apply ALL migrations (0001-0008) in one go.
-- Run this ONCE in the Supabase SQL Editor of the staging project
-- (ibqosqowajpcdxqcbcyy) AFTER schema.sql has been applied. Idempotent only
-- if the schema was empty; re-running on a partially-applied DB may error.
-- ============================================================================

-- ===== 1. supabase\migrations\202612010001_shopee_sandbox.sql =====
-- Apply in a separate staging project after its legacy schema has been verified.
begin;

create table public.shopee_authorizations (
  workspace_id uuid primary key references auth.users(id),
  state_hash text not null unique,
  expires_at timestamptz not null,
  issued_at timestamptz not null default now()
);
create table public.marketplace_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  platform text not null check (platform = 'shopee'),
  environment text not null check (environment = 'sandbox'),
  shop_id text not null check (shop_id ~ '^[1-9][0-9]*$'),
  shop_name text, token_ciphertext text not null, expires_at timestamptz not null,
  revision uuid not null default gen_random_uuid(), refresh_started_at timestamptz,
  checked_at timestamptz, health text not null default 'authorized'
    check (health in ('authorized','healthy','permission','limited','unavailable','authorization','invalid_response')),
  unique (workspace_id, platform, environment, shop_id)
);
create table public.marketplace_api_logs (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references auth.users(id),
  action text not null, outcome text not null, created_at timestamptz not null default now()
);
create index marketplace_api_logs_workspace_time on public.marketplace_api_logs(workspace_id, created_at desc);
alter table public.shopee_authorizations enable row level security;
alter table public.marketplace_accounts enable row level security;
alter table public.marketplace_api_logs enable row level security;
revoke all on public.shopee_authorizations, public.marketplace_accounts, public.marketplace_api_logs from public, anon, authenticated;
grant select, insert, update, delete on public.shopee_authorizations, public.marketplace_accounts to service_role;
grant select, insert on public.marketplace_api_logs to service_role;

create function public.begin_shopee_authorization(p_workspace uuid, p_hash text)
returns boolean language sql set search_path = '' as $$
  with issued as (
    insert into public.shopee_authorizations (workspace_id,state_hash,expires_at)
    values (p_workspace, p_hash, now() + interval '10 minutes')
    on conflict (workspace_id) do update set state_hash = excluded.state_hash,
      expires_at = excluded.expires_at, issued_at = now()
    where public.shopee_authorizations.issued_at < now() - interval '15 seconds'
    returning 1
  ) select exists(select from issued);
$$;
revoke all on function public.begin_shopee_authorization(uuid,text) from public, anon, authenticated;
grant execute on function public.begin_shopee_authorization(uuid,text) to service_role;
commit;


-- ===== 2. supabase\migrations\202612010002_shopee_products.sql =====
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


-- ===== 3. supabase\migrations\202612010003_product_mapping.sql =====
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


-- ===== 4. supabase\migrations\202612010004_stock_sync.sql =====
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


-- ===== 5. supabase\migrations\202612010005_stock_levels.sql =====
-- Apply in a separate staging project after its legacy schema has been verified.
-- P4: worker trigger to enqueue a follow-up sync job whenever a stock reservation is
-- recorded. Idempotent per movement; the worker processes these jobs and reconciles.
begin;

create function public.enqueue_stock_sync() returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.sync_jobs (workspace_id, kind, payload, idempotency_key)
  values (
    NEW.workspace_id,
    'stock_push',
    jsonb_build_object('movement_id', NEW.id, 'mapping_id', NEW.mapping_id),
    'movement:' || NEW.id::text
  )
  on conflict (idempotency_key) do nothing;
  return NEW;
end;
$$;

create trigger stock_movements_enqueue_sync
  after insert on public.stock_movements
  for each row execute function public.enqueue_stock_sync();

commit;


-- ===== 6. supabase\migrations\202612010006_approvals_listing_drafts.sql =====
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


-- ===== 7. supabase\migrations\202612010007_sync_worker.sql =====
-- Apply in a separate staging project after its legacy schema has been verified.
-- P4 completion: atomic job claiming so concurrent workers never double-process a job,
-- plus a requeue guard for jobs abandoned mid-flight (worker crash). Parallel lane only:
-- this migration never touches hats, sales, profit, or HPP logic.
begin;

-- Claim due jobs atomically. Two workers racing get disjoint sets because each row is
-- locked with FOR UPDATE ... SKIP LOCKED and flipped to 'processing' in the same statement.
create function public.claim_sync_jobs(p_worker text, p_limit integer default 10)
returns setof public.sync_jobs language plpgsql set search_path = '' as $$
begin
  return query
  with due as (
    select j.id
    from public.sync_jobs j
    where j.status = 'pending' and j.run_at <= now()
    order by j.run_at
    limit greatest(1, least(coalesce(p_limit, 10), 100))
    for update skip locked
  )
  update public.sync_jobs j
  set status = 'processing', attempts = j.attempts + 1, updated_at = now()
  from due
  where j.id = due.id
  returning j.*;
end;
$$;

-- Requeue jobs stuck in 'processing' longer than the lease (worker died before finishing).
-- Returns how many were moved back to pending. Called periodically by the worker loop.
create function public.requeue_stale_sync_jobs(p_lease_seconds integer default 120)
returns integer language plpgsql set search_path = '' as $$
declare
  moved integer;
begin
  with stale as (
    update public.sync_jobs j
    set status = 'pending', run_at = now(), updated_at = now()
    where j.status = 'processing'
      and j.updated_at < now() - make_interval(secs => greatest(coalesce(p_lease_seconds, 120), 30))
    returning 1
  )
  select count(*) into moved from stale;
  return moved;
end;
$$;

revoke all on function public.claim_sync_jobs(text, integer) from public, anon, authenticated;
revoke all on function public.requeue_stale_sync_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_sync_jobs(text, integer) to service_role;
grant execute on function public.requeue_stale_sync_jobs(integer) to service_role;

commit;

-- ===== 202612010008_ai_office.sql =====
-- P1-P3: AI Office. Additive only; never alters hats, sales, profit or HPP logic.
-- Owner-scoped rows; RLS on; no public/anon/authenticated access; service_role only.
-- If Hermes/provider is not configured, the app reports "Not Configured" and stores nothing fake.
begin;

-- AI employees (Arka is seeded per-workspace on demand by the backend).
create table public.ai_agents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  agent_key text not null check (agent_key in ('arka','tara','gana','raka','nara')),
  name text not null,
  role text not null,
  description text not null default '',
  instructions text not null default '',
  model text,
  enabled boolean not null default true,
  permissions jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, agent_key)
);
create index ai_agents_workspace on public.ai_agents(workspace_id);

-- Chat sessions per agent; archived conversations are hidden from the default list.
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  agent_id uuid not null references public.ai_agents(id) on delete cascade,
  title text not null default 'Percakapan baru',
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_conversations_workspace on public.ai_conversations(workspace_id, updated_at desc);

-- One row per message; assistant rows link to the task that produced them (nullable).
create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','system','tool')),
  content text not null,
  task_id uuid,
  created_at timestamptz not null default now()
);
create index ai_messages_conversation on public.ai_messages(conversation_id, created_at);

-- Persistent tasks so a closed browser does not lose running AI work.
create table public.ai_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  agent_id uuid not null references public.ai_agents(id) on delete cascade,
  parent_task_id uuid references public.ai_tasks(id) on delete set null,
  instruction text not null,
  status text not null default 'pending'
    check (status in ('pending','running','waiting_approval','completed','failed','cancelled')),
  result text,
  error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_tasks_workspace on public.ai_tasks(workspace_id, created_at desc);

-- Step/tool usage summary (never raw chain-of-thought).
create table public.ai_tool_executions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  task_id uuid not null references public.ai_tasks(id) on delete cascade,
  tool text not null,
  input jsonb not null default '{}',
  output jsonb not null default '{}',
  status text not null default 'ok' check (status in ('ok','error')),
  created_at timestamptz not null default now()
);
create index ai_tool_executions_task on public.ai_tool_executions(task_id, created_at);

-- Owner-tunable AI provider settings; the API key lives only in server env, never in this table.
create table public.ai_provider_configs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  provider text not null default 'openai',
  base_url text not null default 'https://api.openai.com/v1',
  default_model text not null default 'gpt-4o-mini',
  enabled boolean not null default false,
  daily_budget numeric,
  monthly_budget numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id)
);

-- Token/cost telemetry per provider call.
create table public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  agent_id uuid references public.ai_agents(id) on delete set null,
  task_id uuid references public.ai_tasks(id) on delete set null,
  model text,
  input_tokens integer,
  output_tokens integer,
  cost_estimate numeric,
  status text not null default 'ok' check (status in ('ok','error')),
  created_at timestamptz not null default now()
);
create index ai_usage_logs_workspace on public.ai_usage_logs(workspace_id, created_at desc);

-- Append-only audit of AI Office actions.
create table public.ai_activity_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references auth.users(id),
  actor uuid,
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index ai_activity_logs_workspace on public.ai_activity_logs(workspace_id, created_at desc);

alter table public.ai_agents enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_tasks enable row level security;
alter table public.ai_tool_executions enable row level security;
alter table public.ai_provider_configs enable row level security;
alter table public.ai_usage_logs enable row level security;
alter table public.ai_activity_logs enable row level security;

revoke all on public.ai_agents, public.ai_conversations, public.ai_messages, public.ai_tasks,
  public.ai_tool_executions, public.ai_provider_configs, public.ai_usage_logs, public.ai_activity_logs
  from public, anon, authenticated;
grant select, insert, update, delete on public.ai_agents, public.ai_conversations, public.ai_messages,
  public.ai_tasks, public.ai_tool_executions, public.ai_provider_configs, public.ai_usage_logs to service_role;
-- Activity logs are append-only.
grant select, insert on public.ai_activity_logs to service_role;

commit;

