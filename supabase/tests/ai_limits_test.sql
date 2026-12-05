-- AI limits (migration 019). Run on a scratch database after all migrations: psql -v ON_ERROR_STOP=1 -d dm -f supabase/tests/ai_limits_test.sql
-- Raises an exception on the first failure.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('aaaaaaaa-0000-4000-8000-000000000001','ai1@example.com'),('aaaaaaaa-0000-4000-8000-000000000002','ai2@example.com') on conflict do nothing;

do $$
declare r record; n int; u1 uuid := 'aaaaaaaa-0000-4000-8000-000000000001'; u2 uuid := 'aaaaaaaa-0000-4000-8000-000000000002'; d date;
begin
  -- defaults seeded
  assert (select value from public.ai_settings where key='free_daily_messages') = 5, 'free default 5';
  assert (select value from public.ai_settings where key='premium_daily_messages') = 15, 'premium default 15';
  assert (select count(*) from public.dm_ai_settings()) = 4, 'four settings';
  -- settings table rejects unknown keys / negatives
  begin insert into public.ai_settings(key,value) values ('bogus',1); assert false, 'unknown key accepted'; exception when check_violation then null; end;
  begin update public.ai_settings set value = -1 where key='max_input_tokens'; assert false, 'negative accepted'; exception when check_violation then null; end;

  -- UTC day
  assert public.dm_ai_today() = (now() at time zone 'utc')::date, 'today is UTC';

  -- reserve up to the limit, then refuse
  for i in 1..5 loop select * into r from public.dm_ai_reserve(u1, 5); assert r.allowed and r.used = i, 'reserve ' || i; end loop;
  select * into r from public.dm_ai_reserve(u1, 5); assert not r.allowed and r.used = 5, '6th refused, count stays 5';
  assert (select count from public.ai_usage where user_id = u1 and day = public.dm_ai_today()) = 5, 'count never exceeds limit';
  -- raising the limit (premium) continues the same day's count
  select * into r from public.dm_ai_reserve(u1, 15); assert r.allowed and r.used = 6, 'upgrade continues from 6';
  -- lowering it (downgrade) blocks
  select * into r from public.dm_ai_reserve(u1, 5); assert not r.allowed and r.used = 6, 'downgrade with 6 used is blocked';
  -- users are independent
  select * into r from public.dm_ai_reserve(u2, 5); assert r.allowed and r.used = 1, 'second user independent';
  -- refund, never below zero
  perform public.dm_ai_refund(u2, public.dm_ai_today()); perform public.dm_ai_refund(u2, public.dm_ai_today()); perform public.dm_ai_refund(u2, public.dm_ai_today());
  assert (select count from public.ai_usage where user_id = u2 and day = public.dm_ai_today()) = 0, 'refund floors at 0';
  -- record tokens + model (accumulates; negative/NULL ignored)
  perform public.dm_ai_record(u1, public.dm_ai_today(), 1000, 50, 'gemini:m');
  perform public.dm_ai_record(u1, public.dm_ai_today(), 500, 25, 'gemini:m');
  perform public.dm_ai_record(u1, public.dm_ai_today(), -9, null, null);
  select * into r from public.ai_usage where user_id = u1 and day = public.dm_ai_today();
  assert r.input_tokens = 1500 and r.output_tokens = 75 and r.model = 'gemini:m', 'tokens accumulate: ' || r.input_tokens || '/' || r.output_tokens || '/' || coalesce(r.model,'null');
  -- status is read-only
  select * into r from public.dm_ai_status(u1); assert r.used = 6 and r.day = public.dm_ai_today(), 'status';
  select * into r from public.dm_ai_status('aaaaaaaa-0000-4000-8000-000000000099'); assert r.used = 0, 'status for a new user is 0';
  assert not exists (select 1 from public.ai_usage where user_id = 'aaaaaaaa-0000-4000-8000-000000000099'), 'status wrote nothing';
  -- yesterday's rows do not count today (reset)
  insert into public.ai_usage (user_id, day, count) values (u2, public.dm_ai_today() - 1, 5);
  select * into r from public.dm_ai_reserve(u2, 5); assert r.allowed and r.used = 1, 'a new UTC day starts at zero';
end $$;

-- signed-in / anonymous roles: no access to settings, no way to call the write functions, can read only their own usage
set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
do $$ begin
  begin perform 1 from public.ai_settings; assert false, 'authenticated read ai_settings'; exception when insufficient_privilege then null; end;
  begin perform public.dm_ai_reserve('aaaaaaaa-0000-4000-8000-000000000001', 999); assert false, 'authenticated ran reserve'; exception when insufficient_privilege then null; end;
  begin perform public.dm_ai_refund('aaaaaaaa-0000-4000-8000-000000000001', current_date); assert false, 'authenticated ran refund'; exception when insufficient_privilege then null; end;
  begin perform public.dm_ai_record('aaaaaaaa-0000-4000-8000-000000000001', current_date, 1, 1, 'x'); assert false, 'authenticated ran record'; exception when insufficient_privilege then null; end;
  begin perform public.dm_ai_settings(); assert false, 'authenticated ran settings'; exception when insufficient_privilege then null; end;
  begin update public.ai_usage set count = 0; assert false, 'authenticated updated ai_usage'; exception when insufficient_privilege then null; end;
  begin delete from public.ai_usage; assert false, 'authenticated deleted ai_usage'; exception when insufficient_privilege then null; end;
  assert (select count(*) from public.ai_usage) = 1 and (select bool_and(user_id = 'aaaaaaaa-0000-4000-8000-000000000001') from public.ai_usage), 'authenticated sees only own usage rows';
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform 1 from public.ai_settings; assert false, 'anon read ai_settings'; exception when insufficient_privilege then null; end;
  begin perform public.dm_ai_reserve('aaaaaaaa-0000-4000-8000-000000000001', 999); assert false, 'anon ran reserve'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'ai_limits_test: all assertions passed' as result;
rollback;
