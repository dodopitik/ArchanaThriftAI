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
