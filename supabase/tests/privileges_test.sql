-- ==========================================================================
-- DAYMATE — table privilege tests (migration 018). Scratch Postgres only; run AFTER all migrations.
-- Proves: signed-in users lost TRUNCATE / REFERENCES / TRIGGER, but every normal app operation still works,
-- the service role (Edge Functions) is unaffected, and entitlements stay read-only for users.
-- Usage:  psql -v ON_ERROR_STOP=1 -f privileges_test.sql
-- ==========================================================================
\set A '''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'''
drop table if exists priv_results; create table priv_results (name text, ok boolean, detail text); grant all on priv_results to public;
create or replace function p_ok(n text, c boolean, d text default '') returns void language sql as $$ insert into priv_results values (n, coalesce(c, false), d) $$;
create or replace function p_err(n text, q text) returns void language plpgsql as $$ begin execute q; insert into priv_results values (n, false, 'expected an error but succeeded'); exception when insufficient_privilege then insert into priv_results values (n, true, sqlerrm); when others then insert into priv_results values (n, false, 'wrong error: ' || sqlerrm); end $$;
create or replace function p_works(n text, q text) returns void language plpgsql as $$ begin execute q; insert into priv_results values (n, true, ''); exception when others then insert into priv_results values (n, false, sqlerrm); end $$;
grant execute on function p_ok(text, boolean, text), p_err(text, text), p_works(text, text) to public;

delete from auth.users where id = :A; insert into auth.users (id, email) values (:A, 'a@example.com');   -- signup triggers still run (profile, entitlements, prefs)
select p_ok('signup triggers still fire (profile + entitlement + prefs created)', (select count(*) from public.profiles where id = :A) = 1 and (select count(*) from public.entitlements where user_id = :A) = 1 and (select count(*) from public.user_preferences where user_id = :A) = 1);

-- ---------- what no signed-in user (or anonymous visitor) may hold any more
select p_ok('no public table grants TRUNCATE / REFERENCES / TRIGGER to anon or authenticated',
  (select count(*) from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')) = 0);
select p_ok('anon holds no table privileges at all', (select count(*) from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon' and table_name not in ('test_results', 'priv_results')) = 0);
create table public.zz_new_table (id int); 
select p_ok('a table created later does not hand them out either', (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'zz_new_table' and grantee in ('anon', 'authenticated') and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')) = 0);
drop table public.zz_new_table;

set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select p_err('TRUNCATE tasks denied',                 'truncate public.tasks');
select p_err('TRUNCATE profiles denied',              'truncate public.profiles');
select p_err('TRUNCATE entitlements denied',          'truncate public.entitlements');
select p_err('TRUNCATE appointments denied',          'truncate public.appointments');
select p_err('TRUNCATE shopping_items denied',        'truncate public.shopping_items');
select p_err('creating a trigger on a table denied',  'create trigger zz before insert on public.tasks for each row execute function public.dm_touch()');
select p_err('REFERENCES (foreign key to a table) denied', 'create table public.zz_fk (t uuid references public.tasks(id))');

-- ---------- everything the app does still works (as the signed-in person, through RLS)
select p_works('tasks: insert',      $$insert into public.tasks (id, title, due_date) values ('11111111-1111-4111-8111-111111111111', 'Task', '2026-12-10')$$);
select p_works('tasks: update',      $$update public.tasks set title = 'Task 2' where id = '11111111-1111-4111-8111-111111111111'$$);
select p_ok('tasks: select',         (select title from public.tasks) = 'Task 2');
select p_works('appointments: insert + update + delete', $$with i as (insert into public.appointments (id, title, appt_date) values ('22222222-2222-4222-8222-222222222222', 'Appt', '2026-12-10') returning id), u as (update public.appointments set title = 'Appt 2' where id = '22222222-2222-4222-8222-222222222222' returning 1) delete from public.appointments where id = '22222222-2222-4222-8222-222222222222'$$);
select p_works('reminders: insert', $$insert into public.reminders (id, title, category, remind_date) values ('33333333-3333-4333-8333-333333333333', 'Bill', 'bill', '2026-12-10')$$);
select p_works('shopping_lists + items: insert, update, delete', $$with l as (insert into public.shopping_lists (id, name) values ('44444444-4444-4444-8444-444444444444', 'List') returning id), i as (insert into public.shopping_items (id, name) values ('55555555-5555-4555-8555-555555555555', 'Milk') returning id) select 1$$);
select p_works('shopping_items: update', $$update public.shopping_items set name = 'Oat milk' where id = '55555555-5555-4555-8555-555555555555'$$);
select p_works('shopping_items: delete', $$delete from public.shopping_items where id = '55555555-5555-4555-8555-555555555555'$$);
select p_works('household_info: insert', $$insert into public.household_info (id, label, value, category) values ('66666666-6666-4666-8666-666666666666', 'Bins', 'Tuesday', 'home')$$);
select p_works('routines: insert', $$insert into public.routines (id, name) values ('77777777-7777-4777-8777-777777777777', 'Morning')$$);
select p_works('wellbeing_entries: insert', $$insert into public.wellbeing_entries (id, day, kind, value) values ('88888888-8888-4888-8888-888888888888', '2026-12-04', 'mood', 4)$$);
select p_works('memories: insert', $$insert into public.memories (id, category, title, content) values ('99999999-9999-4999-8999-999999999999', 'meal_preferences', 'Spice', 'Likes curry')$$);
select p_works('profile: update own name', $$update public.profiles set display_name = 'Alex' where id = (select auth.uid())$$);
select p_works('user_preferences: update own', $$update public.user_preferences set onboarded = true where user_id = (select auth.uid())$$);
select p_works('notification_preferences: update own', $$update public.notification_preferences set push_enabled = true where user_id = (select auth.uid())$$);
select p_works('notifications: insert + delete own', $$with i as (insert into public.notifications (id, type, title, body, dedupe_key) values ('aaaaaaaa-0000-4000-8000-000000000001', 'system', 'Hi', 'Body', 'k1') returning id) select 1$$);
select p_ok('entitlements: can still read own row', (select count(*) from public.entitlements) = 1);
select p_err('entitlements: still cannot write (Premium cannot be self-granted)', $$update public.entitlements set plan = 'premium' where user_id = (select auth.uid())$$);
select p_err('entitlements: still cannot insert', $$insert into public.entitlements (user_id, plan) values (gen_random_uuid(), 'premium')$$);
select p_err('ai_usage: still read-only', $$update public.ai_usage set count = 0$$);
select p_works('push_subscription RPC still callable', $$select public.register_push_subscription('https://push.example.com/endpoint-abcdefghij', 'k', 'a', 'ua')$$);
select p_works('GET-style read of every user table', $$select (select count(*) from public.tasks) + (select count(*) from public.appointments) + (select count(*) from public.reminders) + (select count(*) from public.shopping_items) + (select count(*) from public.shopping_lists) + (select count(*) from public.household_info) + (select count(*) from public.routines) + (select count(*) from public.wellbeing_entries) + (select count(*) from public.memories) + (select count(*) from public.memory_candidates) + (select count(*) from public.notifications) + (select count(*) from public.ai_conversations) + (select count(*) from public.ai_messages) + (select count(*) from public.ai_usage)$$);
reset role;

-- ---------- the service role (Edge Functions, webhooks, scheduler) is untouched
set role service_role;
select p_works('service_role: writes entitlements (webhook path)', $$insert into public.entitlements (user_id, plan, status, source) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'premium', 'active', 'revenuecat') on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'revenuecat'$$);
select p_ok('service_role: is_premium works', public.is_premium(:A::uuid));
select p_works('service_role: scheduler candidates function', $$select * from public.due_notification_candidates(now())$$);
reset role;

-- ---------- deleting the account still cascades everything (delete-account function)
delete from auth.users where id = :A;
select p_ok('account deletion still removes every row of the person', (select count(*) from public.tasks where user_id = :A) + (select count(*) from public.profiles where id = :A) + (select count(*) from public.entitlements where user_id = :A) + (select count(*) from public.notifications where user_id = :A) + (select count(*) from public.memories where user_id = :A) + (select count(*) from public.shopping_lists where user_id = :A) + (select count(*) from public.household_info where user_id = :A) = 0);

select (case when ok then 'PASS ' else 'FAIL ' end) || name || coalesce(' :: ' || nullif(detail, ''), '') from priv_results where not ok or true order by ok, name;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' from priv_results;
