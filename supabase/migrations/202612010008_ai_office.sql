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

