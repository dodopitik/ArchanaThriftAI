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
