-- ============================================================================
-- Free unlimited plan upgrade (replaces 72-hour trial with permanent free tier)
--
-- Owner decision:
--   Upgrade the `trial` billing_plans row into `Free unlimited` (duration:
--   forever / `none`, `current_period_end = NULL`) with expanded daily limits:
--     - Auto-Bewerb automation & daily email sending: 5 / day (Gmail & Outlook)
--     - Smart opportunity searches: 50 / day
--     - Cover letters (DIN 5008): 3 / day
--     - German CVs (resume_ai): 3 + 1 Bewerbung Scanner run
--     - Deckblatt Studio: 5 / day
--     - Saved opportunities & applications: 20
--     - Document upload cap: 2 MB / file
--     - One activation per eligible account, no card required.
--
-- Idempotent and forward-only:
--   1. Updates `public.billing_plans` row for `plan_id = 'trial'`.
--   2. Upgrades existing `plan = 'trial'` rows (active or expired) to active
--      unbounded (`current_period_end = NULL`) so existing users receive Free
--      unlimited forever without manual intervention.
--   3. Updates `public.activate_trial(uuid)` to grant `current_period_end = NULL`
--      while preserving the one-activation-per-account (`trial_activated_at`)
--      and active-paid-plan protection guarantees.
-- ============================================================================

update public.billing_plans
set
  label = 'Free unlimited',
  emails_per_day = 5,
  ai_requests_per_day = 15,
  price_cents = 0,
  duration_kind = 'none',
  duration_value = 0,
  is_commercial = false,
  feature_limits = '{"ai_assistant": 15, "cover_letter": 3, "resume_ai": 3, "scanner": 1, "deckblatt": 5, "email_drafts": 10, "opportunity_search": 50, "saved_opportunities": 20, "saved_applications": 20, "salary_calculator": null, "automation": 5, "upload": 2}'::jsonb
where plan_id = 'trial';

-- Upgrade existing trial rows (including previously expired 72h trials) to
-- permanent active Free unlimited access without touching paid or canceled rows.
update public.subscriptions
set
  status = 'active',
  current_period_end = null
where plan = 'trial'
  and status in ('active', 'expired');

create or replace function public.activate_trial(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  now_ts timestamptz := timezone('utc', now());
  row_id uuid;
  row_plan text;
  row_status text;
  row_end timestamptz;
  row_trial timestamptz;
  trial_end timestamptz;
  fresh_row boolean := false;
begin
  if p_user_id is null then
    raise exception 'missing_user_id';
  end if;

  select s.id, s.plan, s.status, s.current_period_end, s.trial_activated_at
    into row_id, row_plan, row_status, row_end, row_trial
    from public.subscriptions s
   where s.user_id = p_user_id
   for update;

  -- One free-plan activation per account, ever (server-stored stamp).
  if row_trial is not null then
    return jsonb_build_object(
      'status', 'trial_already_used',
      'plan_id', null,
      'current_period_start', null,
      'current_period_end', null,
      'trial_activated_at', to_char(row_trial at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );
  end if;

  -- A valid paid subscription exists: never downgrade it.
  if row_id is not null
     and row_plan not in ('free', 'trial')
     and row_status = 'active'
     and (row_end is null or row_end > now_ts) then
    return jsonb_build_object(
      'status', 'paid_active',
      'plan_id', row_plan,
      'current_period_start', null,
      'current_period_end', to_char(row_end at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'trial_activated_at', null
    );
  end if;

  -- Free unlimited has no expiry (`duration_kind = 'none'` -> NULL).
  trial_end := public.subscription_period_end(now_ts, 'none', 0);

  if row_id is null then
    insert into public.subscriptions
      (user_id, plan, status, provider, current_period_start, current_period_end, trial_activated_at)
    values
      (p_user_id, 'trial', 'active', 'manual', now_ts, trial_end, now_ts)
    on conflict (user_id) do nothing
    returning id into row_id;
    fresh_row := (row_id is not null);
  end if;

  if not fresh_row then
    select s.id, s.trial_activated_at
      into row_id, row_trial
      from public.subscriptions s
     where s.user_id = p_user_id
     for update;

    if row_trial is not null then
      return jsonb_build_object(
        'status', 'trial_already_used',
        'plan_id', null,
        'current_period_start', null,
        'current_period_end', null,
        'trial_activated_at', to_char(row_trial at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      );
    end if;

    update public.subscriptions
       set plan = 'trial',
           status = 'active',
           provider = 'manual',
           current_period_start = now_ts,
           current_period_end = trial_end,
           canceled_at = null,
           trial_activated_at = now_ts
     where id = row_id;
  end if;

  insert into public.subscription_audit_logs
    (user_id, actor_user_id, action, previous_plan, new_plan,
     previous_status, new_status, previous_period_end, new_period_end, reason)
  values
    (p_user_id, p_user_id, 'trial_activated', row_plan, 'trial',
     row_status, 'active', row_end, trial_end, 'self_service_free_unlimited');

  return jsonb_build_object(
    'status', 'activated',
    'plan_id', 'trial',
    'current_period_start', to_char(now_ts at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'current_period_end', null,
    'trial_activated_at', to_char(now_ts at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  );
end;
$$;

revoke all on function public.activate_trial(uuid) from public;
grant execute on function public.activate_trial(uuid) to service_role;
