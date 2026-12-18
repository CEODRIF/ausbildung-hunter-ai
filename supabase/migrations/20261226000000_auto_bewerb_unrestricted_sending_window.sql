-- ============================================================================
-- AUTO BEWERB — UNRESTRICTED 24/7 SENDING (removes 07:30–10:30 window gate).
--
-- Every user can now start immediate batches and schedule campaigns at any
-- hour of the day. The 3:30 per-account inter-batch gate and atomic
-- conditional status flip remain unchanged.
--
-- FORWARD-ONLY + IDEMPOTENT: create or replace + explicit grants; safe to
-- re-run. No schema changes, no RLS changes, no data changes.
-- ============================================================================

create or replace function public.claim_startable_auto_bewerb_batches(p_limit integer default 5)
returns setof public.auto_bewerb_batches
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  v_account uuid;
  v_last_start timestamptz;
begin
  for rec in
    select b.id
      from public.auto_bewerb_batches b
     where b.status in ('scheduled', 'waiting')
       and (b.scheduled_at is null or b.scheduled_at <= now())
     order by coalesce(b.scheduled_at, b.created_at) asc
     limit greatest(1, least(p_limit, 10))
     for update skip locked
  loop
    select account_id into v_account
      from public.auto_bewerb_batches where id = rec.id;

    select max(started_at) into v_last_start
      from public.auto_bewerb_batches
     where account_id = v_account
       and started_at is not null
       and id <> rec.id;

    if v_last_start is not null
       and v_last_start + interval '3 minutes 30 seconds' > now() then
      if (select status from public.auto_bewerb_batches where id = rec.id) = 'scheduled' then
        update public.auto_bewerb_batches
           set status = 'waiting', updated_at = now()
         where id = rec.id;
      end if;
      continue;
    end if;

    update public.auto_bewerb_batches
       set status = 'sending', started_at = now(), updated_at = now()
     where id = rec.id
       and status in ('scheduled', 'waiting')
       and (scheduled_at is null or scheduled_at <= now())
     returning * into rec;
    return next rec;
  end loop;
  return;
end;
$$;

revoke execute on function public.claim_startable_auto_bewerb_batches(integer) from anon, authenticated;
grant execute on function public.claim_startable_auto_bewerb_batches(integer) to service_role;
