-- DAYMATE 019 — AI usage limits & cost protection.
-- Extends the existing ai_usage / dm_ai_bump allowance (005). Nothing is dropped. Safe to re-run.
--   * ai_settings : central, admin-only settings (free/premium daily messages, max input/output tokens).
--   * ai_usage    : + input_tokens, output_tokens, model (per user, per UTC day).
--   * dm_ai_reserve / dm_ai_refund / dm_ai_record : atomic, service-role-only; the allowance day is always the UTC day.
-- Change a setting (as the project owner, in the Supabase SQL editor):
--   update public.ai_settings set value = 20 where key = 'premium_daily_messages';

create table if not exists public.ai_settings (
  key        text primary key check (key in ('free_daily_messages','premium_daily_messages','max_input_tokens','max_output_tokens')),
  value      integer not null check (value >= 0),
  updated_at timestamptz not null default now()
);
alter table public.ai_settings enable row level security;          -- no policies: nobody but the service role can read or write
revoke all on public.ai_settings from public, anon, authenticated;
grant select, insert, update, delete on public.ai_settings to service_role;

insert into public.ai_settings (key, value) values
  ('free_daily_messages', 5), ('premium_daily_messages', 15), ('max_input_tokens', 6000), ('max_output_tokens', 1000)
on conflict (key) do nothing;

alter table public.ai_usage add column if not exists input_tokens  bigint not null default 0 check (input_tokens  >= 0);
alter table public.ai_usage add column if not exists output_tokens bigint not null default 0 check (output_tokens >= 0);
alter table public.ai_usage add column if not exists model         text;

-- Today in UTC, the one clock every plan resets on.
create or replace function public.dm_ai_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'utc')::date $$;

-- Settings as one row (service role only).
create or replace function public.dm_ai_settings()
returns table (key text, value integer)
language sql stable security definer set search_path = '' as $$ select s.key, s.value from public.ai_settings s $$;

-- Take one message from today's allowance, atomically (row lock): two simultaneous requests can never both take the last one.
create or replace function public.dm_ai_reserve(p_user uuid, p_limit integer)
returns table (allowed boolean, used integer, day date)
language plpgsql security definer set search_path = '' as $$
declare c integer; d date := public.dm_ai_today();
begin
  insert into public.ai_usage (user_id, day, count) values (p_user, d, 0) on conflict do nothing;
  update public.ai_usage u set count = u.count + 1 where u.user_id = p_user and u.day = d and u.count < p_limit returning u.count into c;
  if c is null then
    select u.count into c from public.ai_usage u where u.user_id = p_user and u.day = d;
    return query select false, coalesce(c, 0), d;
  end if;
  return query select true, c, d;
end $$;

-- Give a message back (the AI failed or the request was refused after reserving). Never goes below zero.
create or replace function public.dm_ai_refund(p_user uuid, p_day date)
returns void language sql security definer set search_path = '' as $$
  update public.ai_usage set count = greatest(0, count - 1) where user_id = p_user and day = p_day;
$$;

-- Add the tokens a successful call used, and remember which model answered.
create or replace function public.dm_ai_record(p_user uuid, p_day date, p_in bigint, p_out bigint, p_model text)
returns void language sql security definer set search_path = '' as $$
  update public.ai_usage set input_tokens = input_tokens + greatest(0, coalesce(p_in, 0)),
         output_tokens = output_tokens + greatest(0, coalesce(p_out, 0)), model = left(coalesce(p_model, model), 80)
   where user_id = p_user and day = p_day;
$$;

-- Read-only status for the "N of M remaining" line (no allowance is used).
create or replace function public.dm_ai_status(p_user uuid)
returns table (used integer, day date)
language sql stable security definer set search_path = '' as $$
  select coalesce((select u.count from public.ai_usage u where u.user_id = p_user and u.day = public.dm_ai_today()), 0), public.dm_ai_today()
$$;

revoke all on function public.dm_ai_today(), public.dm_ai_settings(), public.dm_ai_reserve(uuid, integer), public.dm_ai_refund(uuid, date),
  public.dm_ai_record(uuid, date, bigint, bigint, text), public.dm_ai_status(uuid) from public, anon, authenticated;
grant execute on function public.dm_ai_today(), public.dm_ai_settings(), public.dm_ai_reserve(uuid, integer), public.dm_ai_refund(uuid, date),
  public.dm_ai_record(uuid, date, bigint, bigint, text), public.dm_ai_status(uuid) to service_role;
