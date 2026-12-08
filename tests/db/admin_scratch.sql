-- Orvane — migration 025 (admin statistics) database test. SCRATCH Postgres only, never Supabase.
-- Run with tests/db/run_admin_scratch.sh
\set ON_ERROR_STOP on
reset role;
create or replace function t_assert(ok boolean, msg text) returns void language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAIL: %', msg; end if; raise notice 'ok   - %', msg; end $$;
create or replace function t_fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;

\set adm '''aaaaaaaa-0000-4000-8000-000000000001'''
\set u1  '''bbbbbbbb-0000-4000-8000-000000000002'''
\set u2  '''cccccccc-0000-4000-8000-000000000003'''
\set u3  '''dddddddd-0000-4000-8000-000000000004'''
insert into auth.users (id, email, created_at, last_sign_in_at) values
  (:adm, 'owner@example.com', now() - interval '40 days', now() - interval '2 hours'),
  (:u1,  'one@example.com',   now() - interval '3 days',  null),
  (:u2,  'two@example.com',   now(),                      now() - interval '20 days'),
  (:u3,  'three@example.com', now() - interval '100 days', now() - interval '90 days');
insert into public.admins (user_id) select id from auth.users where lower(email) = lower('OWNER@example.com');

-- some content: u1 has tasks and a bill, u2 shopping and income
insert into public.tasks (user_id, id, title, due_date) values (:u1, gen_random_uuid(), 'Secret task title', current_date);
insert into public.reminders (user_id, id, title, category, remind_date) values (:u1, gen_random_uuid(), 'Council tax', 'bill', current_date);
insert into public.shopping_items (user_id, id, name) values (:u2, gen_random_uuid(), 'Milk');
insert into public.household_info (user_id, id, label, category) values (:u2, gen_random_uuid(), 'Wages', 'income');
insert into public.ai_usage (user_id, day, count) values (:u1, (now() at time zone 'Europe/London')::date, 4);

-- Premium: u1 monthly, u2 yearly trial; u3 an ended subscription
update public.entitlements set plan = 'premium', status = 'active', source = 'revenuecat', product_id = 'orvane_monthly', will_renew = false, current_period_end = now() + interval '10 days' where user_id = :u1;
update public.entitlements set plan = 'premium', status = 'trialing', source = 'revenuecat', product_id = 'orvane_annual', will_renew = true, current_period_end = now() + interval '5 days' where user_id = :u2;
update public.entitlements set plan = 'premium', status = 'canceled', source = 'revenuecat', current_period_end = now() - interval '1 day' where user_id = :u3;

-- u1 and the admin share (the admin is Free, so the admin is covered by u1)
set role authenticated; select set_config('request.jwt.claim.sub', :u1, false);
select public.circle_create_invite() ->> 'code' as code \gset
select set_config('request.jwt.claim.sub', :adm, false);
select t_assert((public.circle_join(:'code') ->> 'ok')::boolean, 'admin joins u1''s circle');

-- ---------- who may ask ----------
select set_config('request.jwt.claim.sub', :u1, false);
select t_assert(not public.is_admin(), 'a normal user is not an admin');
select t_assert(t_fails('select public.admin_stats()'), 'a normal user is refused admin_stats()');
select t_assert(t_fails('select count(*) from public.admins'), 'a normal user cannot read the admins table');
select t_assert(t_fails($q$insert into public.admins (user_id) values (auth.uid())$q$), 'a normal user cannot make themselves an admin');
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t_assert(t_fails('select public.admin_stats()'), 'a signed-out visitor is refused admin_stats()');
select t_assert(t_fails('select public.is_admin()'), 'a signed-out visitor cannot even call is_admin()');
reset role; set role authenticated;

select set_config('request.jwt.claim.sub', :adm, false);
select t_assert(public.is_admin(), 'the admin is an admin');
select public.admin_stats() as s \gset

-- ---------- the numbers ----------
select t_assert((:'s'::jsonb #>> '{users,total}')::int = 4, 'total users 4');
select t_assert((:'s'::jsonb #>> '{users,today}')::int = 1, 'one sign-up today');
select t_assert((:'s'::jsonb #>> '{users,last_7}')::int = 2, 'two sign-ups in the last 7 days');
select t_assert(jsonb_array_length(:'s'::jsonb #> '{users,by_day}') = 30, 'thirty days in the sign-up chart');
select t_assert((:'s'::jsonb #>> '{active,day_1}')::int = 3, 'active today: admin (sign-in), u1 (content + AI), u2 (content)');
select t_assert((:'s'::jsonb #>> '{active,day_30}')::int = 3, 'u3 (last seen 90 days ago) is not active in 30 days');
select t_assert((:'s'::jsonb #>> '{premium,total}')::int = 2, 'two people have their own Premium');
select t_assert((:'s'::jsonb #>> '{premium,monthly}')::int = 1, 'one monthly');
select t_assert((:'s'::jsonb #>> '{premium,trial}')::int = 1, 'one on the yearly trial');
select t_assert((:'s'::jsonb #>> '{premium,yearly}')::int = 0, 'no paid yearly yet');
select t_assert((:'s'::jsonb #>> '{premium,cancelling}')::int = 1, 'one set not to renew');
select t_assert((:'s'::jsonb #>> '{premium,partners_covered}')::int = 1, 'the admin is covered as u1''s partner');
select t_assert((:'s'::jsonb #>> '{sharing,pairs}')::int = 1, 'one sharing pair');
select t_assert((:'s'::jsonb #>> '{features,tasks}')::int = 1 and (:'s'::jsonb #>> '{features,bills}')::int = 1, 'tasks and bills each used by one person');
select t_assert((:'s'::jsonb #>> '{features,reminders}')::int = 0, 'a bill is not counted as a reminder');
select t_assert((:'s'::jsonb #>> '{features,income}')::int = 1 and (:'s'::jsonb #>> '{features,shopping}')::int = 1, 'income and shopping each used by one person');
select t_assert((:'s'::jsonb #>> '{ai,messages_today}')::int = 4 and (:'s'::jsonb #>> '{ai,users_7}')::int = 1, 'four AI messages today from one person');

-- ---------- nothing personal comes back ----------
select t_assert(position('example.com' in :'s') = 0, 'no email address in the result');
select t_assert(position('Secret task' in :'s') = 0 and position('Council tax' in :'s') = 0 and position('Wages' in :'s') = 0, 'no item text in the result');
select t_assert(position('bbbbbbbb' in :'s') = 0 and position('aaaaaaaa' in :'s') = 0, 'no user id in the result');

reset role;
select 'ALL ADMIN CHECKS PASSED';
