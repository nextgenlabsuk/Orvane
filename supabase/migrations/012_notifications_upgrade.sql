-- Stage 8: Notifications upgrade.
-- ADDITIVE ONLY: the existing due_notification_candidates() and morning_summary_candidates() are NOT touched.
-- Adds: evening unfinished-task summary, key-date reminders and chore reminders (all user-owned data, own prefs).
-- Every new alert goes through the existing path: a unique (user_id, dedupe_key) row in `notifications`, then Web Push.
-- The client mirrors these rules in js/schedule.js with the SAME keys and wording (tests/schedule_parity_test.mjs).

-- 1. preferences ------------------------------------------------------------
alter table public.notification_preferences
  add column if not exists evening_summary_enabled boolean not null default false,
  add column if not exists evening_summary_time    time    not null default '19:00',
  add column if not exists dates_enabled           boolean not null default true,
  add column if not exists chores_enabled          boolean not null default true;

-- Free accounts can't switch the evening summary on (same rule as the morning briefing).
create or replace function public.dm_limit_notification_prefs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_premium(new.user_id) then
    new.lead_minutes := new.lead_minutes[1:1];          -- free: one lead time only
    new.morning_summary_enabled := false;               -- free: no morning briefing
    new.evening_summary_enabled := false;               -- free: no evening summary
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- 2. allowed notification types ----------------------------------------------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type = any (array['task','appointment','reminder','bill','missed','summary','system','evening','date','chore']));

-- 3. helpers (a hand-edited or malformed value must never break the scheduler) --
create or replace function public.dm_try_jsonb(p text) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  return p::jsonb;
exception when others then
  return null;
end $$;

create or replace function public.dm_try_date(p text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then
  return null;
end $$;

-- Does a key date (start d, repeat r) happen on day o?  Month-end days clamp (31st -> 28/29/30; 29 Feb -> 28 Feb).
create or replace function public.dm_occurs_on(d date, r text, o date) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when d is null or o is null or o < d then false
    when r = 'yearly'  then extract(month from o) = extract(month from d)
                        and extract(day from o) = least(extract(day from d),
                              extract(day from (date_trunc('month', o) + interval '1 month' - interval '1 day')))
    when r = 'monthly' then extract(day from o) = least(extract(day from d),
                              extract(day from (date_trunc('month', o) + interval '1 month' - interval '1 day')))
    else o = d
  end
$$;

-- 4. evening summary: Premium, once per local day, from the chosen time for 2 h, only if something is unfinished ----
create or replace function public.evening_summary_candidates(p_now timestamptz default now())
returns table (user_id uuid, title text, body text, day_key text)
language sql
stable
security definer
set search_path = ''
as $$
  select np.user_id,
         'Evening check-in',
         concat_ws(', ',
           case when c.tasks > 0 then c.tasks || ' task' || case when c.tasks = 1 then '' else 's' end end,
           case when c.reminders > 0 then c.reminders || ' reminder' || case when c.reminders = 1 then '' else 's' end end,
           case when c.bills > 0 then c.bills || ' bill' || case when c.bills = 1 then '' else 's' end end
         ) || ' still to do today',
         'evening:' || to_char(b.day, 'YYYY-MM-DD')
    from public.notification_preferences np
    join public.profiles p on p.id = np.user_id
    cross join lateral (
      select (p_now at time zone p.timezone)::date - g as day from generate_series(0, 1) g
    ) b
    cross join lateral (
      select
        (select count(*) from public.tasks t where t.user_id = np.user_id and not t.completed
            and t.deleted_at is null and t.due_date <= b.day)::int as tasks,
        (select count(*) from public.reminders r where r.user_id = np.user_id and not r.done
            and r.deleted_at is null and r.category = 'general' and r.remind_date = b.day)::int as reminders,
        (select count(*) from public.reminders r where r.user_id = np.user_id and not r.done
            and r.deleted_at is null and r.category = 'bill' and r.remind_date = b.day)::int as bills
    ) c
   where np.push_enabled
     and np.evening_summary_enabled
     and public.is_premium(np.user_id)
     and c.tasks + c.reminders + c.bills > 0
     and ((b.day + np.evening_summary_time) at time zone p.timezone) <= p_now
     and ((b.day + np.evening_summary_time) at time zone p.timezone) + interval '2 hours' > p_now;
$$;

-- 5. key dates (household_info, category 'date', value {"d":"YYYY-MM-DD","r":"yearly|monthly|","t":"note"}):
--    7 days before and on the day, at the user's default time. Free + Premium. -------------------------------------
create or replace function public.key_date_candidates(
  p_now timestamptz default now(),
  p_catchup interval default interval '2 hours'
)
returns table (user_id uuid, source_id uuid, title text, body text, lead integer, occ_date text, notify_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select h.user_id, h.id, h.label, public.dm_try_jsonb(h.value) as j,
           np.default_time, p.timezone
      from public.household_info h
      join public.notification_preferences np on np.user_id = h.user_id and np.push_enabled and np.dates_enabled
      join public.profiles p on p.id = h.user_id
     where h.category = 'date' and h.deleted_at is null
  ), d as (
    select b.*, public.dm_try_date(b.j ->> 'd') as dt, coalesce(b.j ->> 'r', '') as rep, coalesce(b.j ->> 't', '') as note
      from base b
     where b.j is not null and jsonb_typeof(b.j) = 'object'
  ), cand as (
    select d.*, l.lead, bd.base_day,
           (bd.base_day + l.lead) as occ,
           ((bd.base_day + d.default_time) at time zone d.timezone) as notify_at
      from d
      cross join (values (7), (0)) as l(lead)
      cross join lateral (
        select (p_now at time zone d.timezone)::date - g as base_day from generate_series(0, 1) g
      ) bd
     where d.dt is not null
  )
  select c.user_id, c.id, c.label,
         (case when c.lead = 0 then 'Today' else 'In ' || c.lead || ' days' end)
           || case when c.note <> '' then ' · ' || c.note else '' end,
         c.lead, to_char(c.occ, 'YYYY-MM-DD'), c.notify_at
    from cand c
   where public.dm_occurs_on(c.dt, c.rep, c.occ)
     and c.notify_at <= p_now and c.notify_at > p_now - p_catchup;
$$;

-- 6. chores (household_info, category 'chore', value {"e":"every","u":"due date","l":"last done","x":0|1,"t":"note"}):
--    on the day it's due, at the user's default time, if it isn't done. No nagging once overdue. ----------------------
create or replace function public.chore_candidates(
  p_now timestamptz default now(),
  p_catchup interval default interval '2 hours'
)
returns table (user_id uuid, source_id uuid, title text, body text, due_date text, notify_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select h.user_id, h.id, h.label, public.dm_try_jsonb(h.value) as j, np.default_time, p.timezone
      from public.household_info h
      join public.notification_preferences np on np.user_id = h.user_id and np.push_enabled and np.chores_enabled
      join public.profiles p on p.id = h.user_id
     where h.category = 'chore' and h.deleted_at is null
  ), c as (
    select b.*, public.dm_try_date(b.j ->> 'u') as due, coalesce(b.j ->> 't', '') as note
      from base b
     where b.j is not null and jsonb_typeof(b.j) = 'object'
       and coalesce(b.j ->> 'x', '0') not in ('1', 'true')
  )
  select c.user_id, c.id, c.label,
         'Due today' || case when c.note <> '' then ' · ' || c.note else '' end,
         to_char(c.due, 'YYYY-MM-DD'),
         ((c.due + c.default_time) at time zone c.timezone)
    from c
   where c.due is not null
     and ((c.due + c.default_time) at time zone c.timezone) <= p_now
     and ((c.due + c.default_time) at time zone c.timezone) > p_now - p_catchup;
$$;

-- 7. only the service role (the Edge Function) may run the scheduling queries ----------------------------------------
revoke all on function public.dm_try_jsonb(text), public.dm_try_date(text), public.dm_occurs_on(date, text, date) from public, anon, authenticated;
revoke all on function public.evening_summary_candidates(timestamptz) from public, anon, authenticated;
revoke all on function public.key_date_candidates(timestamptz, interval) from public, anon, authenticated;
revoke all on function public.chore_candidates(timestamptz, interval) from public, anon, authenticated;
grant execute on function public.dm_try_jsonb(text), public.dm_try_date(text), public.dm_occurs_on(date, text, date) to service_role;
grant execute on function public.evening_summary_candidates(timestamptz) to service_role;
grant execute on function public.key_date_candidates(timestamptz, interval) to service_role;
grant execute on function public.chore_candidates(timestamptz, interval) to service_role;
