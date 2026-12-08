-- Orvane — Migration 025: owner-only admin statistics (idempotent, reversible).
--
-- What it adds:
--   public.admins          who may see the admin screen. One row per admin user id. Nobody can read or change it from the
--                          app (RLS on, no policies, no grants): rows are added only from the SQL editor / service role.
--   public.is_admin()      true when the signed-in person is in public.admins. The app calls this to decide whether to show
--                          the Admin row in Settings. It reveals nothing else.
--   public.admin_stats()   aggregate numbers for the admin screen, or an error for anyone who is not an admin.
--                          TOTALS ONLY: it never returns a name, email, user id, or any text anybody typed.
--
-- The admin's own account is NOT added here (the repo is public, so no email or id is written into it). After applying:
--   insert into public.admins (user_id) select id from auth.users where lower(email) = lower('<admin email>');
--
-- Reverse with: supabase/migrations/025_admin_stats_ROLLBACK.sql.example

create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on table public.admins from anon, authenticated;

-- ---------------------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------------------
create or replace function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tz   constant text := 'Europe/London';
  today date := (now() at time zone tz)::date;
  res  jsonb;
begin
  if not public.is_admin() then
    raise exception 'not_authorised' using errcode = '42501';
  end if;

  with
  -- the last time each person changed anything that syncs, used the AI, or signed in
  touch as (
              select user_id, max(synced_at) as at from public.tasks             group by user_id
    union all select user_id, max(synced_at)       from public.appointments      group by user_id
    union all select user_id, max(synced_at)       from public.reminders         group by user_id
    union all select user_id, max(synced_at)       from public.shopping_items    group by user_id
    union all select user_id, max(synced_at)       from public.shopping_lists    group by user_id
    union all select user_id, max(synced_at)       from public.household_info    group by user_id
    union all select user_id, max(synced_at)       from public.memories          group by user_id
    union all select user_id, max(synced_at)       from public.wellbeing_entries group by user_id
    union all select user_id, max(synced_at)       from public.routines          group by user_id
    union all select user_id, (max(day)::timestamp at time zone tz) from public.ai_usage group by user_id
    union all select id, last_sign_in_at           from auth.users where last_sign_in_at is not null
  ),
  last_seen as (select user_id, max(at) as at from touch group by user_id),
  -- each person's OWN active Premium (same rule as dm_has_own_premium)
  own as (
    select e.user_id, e.source, e.status, e.product_id, e.will_renew
    from public.entitlements e
    where e.plan = 'premium'
      and (e.source = 'lifetime'
           or (e.status in ('active', 'trialing') and (e.current_period_end is null or e.current_period_end > now())))
  ),
  days as (select generate_series(today - 29, today, interval '1 day')::date as d)
  select jsonb_build_object(
    'generated_at', now(),
    'users', jsonb_build_object(
      'total',   (select count(*) from auth.users),
      'today',   (select count(*) from auth.users where (created_at at time zone tz)::date = today),
      'last_7',  (select count(*) from auth.users where (created_at at time zone tz)::date > today - 7),
      'last_30', (select count(*) from auth.users where (created_at at time zone tz)::date > today - 30),
      'by_day',  (select coalesce(jsonb_agg(jsonb_build_object('day', days.d,
                    'n', (select count(*) from auth.users u where (u.created_at at time zone tz)::date = days.d)) order by days.d), '[]'::jsonb)
                  from days)
    ),
    'active', jsonb_build_object(
      'day_1',  (select count(*) from last_seen where at > now() - interval '1 day'),
      'day_7',  (select count(*) from last_seen where at > now() - interval '7 days'),
      'day_30', (select count(*) from last_seen where at > now() - interval '30 days')
    ),
    'premium', jsonb_build_object(
      'total',      (select count(*) from own),
      'monthly',    (select count(*) from own where source not in ('lifetime', 'test', 'manual') and status <> 'trialing'
                       and coalesce(product_id, '') !~* '(annual|year)'),
      'yearly',     (select count(*) from own where source not in ('lifetime', 'test', 'manual') and status <> 'trialing'
                       and coalesce(product_id, '') ~* '(annual|year)'),
      'trial',      (select count(*) from own where status = 'trialing' and source not in ('lifetime', 'test', 'manual')),
      'lifetime',   (select count(*) from own where source = 'lifetime'),
      'test',       (select count(*) from own where source in ('test', 'manual')),
      'cancelling', (select count(*) from own where will_renew is false and source not in ('lifetime', 'test', 'manual')),
      'partners_covered', (select count(*) from public.circle_members m
                             where not exists (select 1 from own o where o.user_id = m.user_id)
                               and exists (select 1 from public.circle_members p join own o on o.user_id = p.user_id
                                           where p.circle_id = m.circle_id and p.user_id <> m.user_id))
    ),
    'sharing', jsonb_build_object(
      'pairs',   (select count(*) from (select circle_id from public.circle_members group by circle_id having count(*) >= 2) c),
      'waiting', (select count(*) from (select circle_id from public.circle_members group by circle_id having count(*) = 1) c)
    ),
    -- how many people use each part of the app (have at least one live item)
    'features', jsonb_build_object(
      'tasks',        (select count(distinct user_id) from public.tasks          where deleted_at is null),
      'appointments', (select count(distinct user_id) from public.appointments   where deleted_at is null),
      'reminders',    (select count(distinct user_id) from public.reminders      where deleted_at is null and category <> 'bill'),
      'bills',        (select count(distinct user_id) from public.reminders      where deleted_at is null and category = 'bill'),
      'shopping',     (select count(distinct user_id) from public.shopping_items where deleted_at is null),
      'household',    (select count(distinct user_id) from public.household_info where deleted_at is null and category in ('note', 'date', 'chore')),
      'income',       (select count(distinct user_id) from public.household_info where deleted_at is null and category = 'income'),
      'budget',       (select count(distinct user_id) from public.household_info where deleted_at is null and category in ('budget', 'spend')),
      'wellbeing',    (select count(distinct user_id) from public.wellbeing_entries where deleted_at is null),
      'routines',     (select count(distinct user_id) from public.routines       where deleted_at is null),
      'memories',     (select count(distinct user_id) from public.memories       where deleted_at is null),
      'phone_alerts', (select count(distinct user_id) from public.push_subscriptions)
    ),
    'ai', jsonb_build_object(
      'messages_today', (select coalesce(sum(count), 0) from public.ai_usage where day = today),
      'messages_7',     (select coalesce(sum(count), 0) from public.ai_usage where day > today - 7),
      'users_7',        (select count(distinct user_id) from public.ai_usage where day > today - 7 and count > 0)
    )
  ) into res;
  return res;
end;
$$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated, service_role;
