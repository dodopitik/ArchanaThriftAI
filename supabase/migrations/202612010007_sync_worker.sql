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
