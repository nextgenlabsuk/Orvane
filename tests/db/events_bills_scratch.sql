-- Hivora — circles stage 3 (calendar events + bills) database test. SCRATCH Postgres only. Needs migration 022 (and the helpers from circles_scratch.sql).
\set ON_ERROR_STOP on
\set g '''99999999-0000-4000-8000-000000000001'''
\set h '''88888888-0000-4000-8000-000000000002'''
\set o '''77777777-0000-4000-8000-000000000003'''
reset role;
insert into auth.users (id) values (:g), (:h), (:o);

insert into public.appointments (user_id, id, title, appt_date) values
  (:g, 'a1000000-0000-4000-8000-000000000001', 'Dentist (private)', '2026-12-10'),
  (:g, 'a1000000-0000-4000-8000-000000000002', 'School play', '2026-12-11');
insert into public.reminders (user_id, id, title, category, remind_date) values
  (:g, 'b1000000-0000-4000-8000-000000000001', 'Rent', 'bill', '2026-12-28'),
  (:g, 'b1000000-0000-4000-8000-000000000002', 'Phone (private)', 'bill', '2026-12-20'),
  (:g, 'b1000000-0000-4000-8000-000000000003', 'Call mum', 'general', '2026-12-09');
insert into public.household_info (user_id, id, label, value, category) values
  (:g, 'c1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', '{"a":65000}', 'amount'),
  (:g, 'c1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', '{"a":3000}', 'amount'),
  (:g, 'c1000000-0000-4000-8000-000000000003', 'Groceries', '{"p":4000}', 'spend');

set role authenticated; select set_config('request.jwt.claim.sub', :g, false);
select public.circle_create_invite() ->> 'code' as code \gset
select set_config('request.jwt.claim.sub', :h, false);
select t_assert((public.circle_join(:'code') ->> 'ok')::boolean, 'H joins G''s circle');
select t_assert((select count(*) from public.appointments) = 0 and (select count(*) from public.reminders) = 0, 'joining shares NO events or bills automatically');
select t_assert((public.circle_status() ->> 'events_bills')::boolean, 'circle_status says events and bills are supported');

select set_config('request.jwt.claim.sub', :g, false);
select t_assert(t_rows($q$update public.appointments set circle_id = (select public.my_circle_id()) where title = 'School play'$q$) = 1, 'G shares one event');
select t_assert(t_rows($q$update public.reminders set circle_id = (select public.my_circle_id()) where title in ('Rent', 'Call mum')$q$) = 2, 'G shares a bill and a reminder');
select t_assert((select circle_id is not null from public.household_info where label = 'b1000000-0000-4000-8000-000000000001'), 'the shared bill''s amount follows it into the circle');
select t_assert((select circle_id is null from public.household_info where label = 'b1000000-0000-4000-8000-000000000002'), 'the private bill''s amount stays private');
select t_assert(t_fails($q$update public.household_info set circle_id = (select public.my_circle_id()) where category = 'spend'$q$), 'spending can never be put in a circle');
select t_assert(t_rows($q$update public.household_info set circle_id = (select public.my_circle_id()) where label = 'b1000000-0000-4000-8000-000000000002'$q$) = 1
  and (select circle_id is null from public.household_info where label = 'b1000000-0000-4000-8000-000000000002'), 'forcing a private bill''s amount into the circle is undone by the database');

select set_config('request.jwt.claim.sub', :h, false);
select t_assert((select string_agg(title, ',' order by title) from public.appointments) = 'School play', 'H sees only the shared event');
select t_assert((select string_agg(title, ',' order by title) from public.reminders) = 'Call mum,Rent', 'H sees only the shared bill and reminder');
select t_assert((select count(*) from public.household_info) = 1 and (select label from public.household_info) = 'b1000000-0000-4000-8000-000000000001', 'H sees the shared bill''s amount and nothing else of G''s money');
select t_assert(t_rows($q$update public.appointments set done = true where title = 'School play'$q$) = 1, 'H can tick the shared event');
select t_assert(t_rows($q$update public.reminders set done = true where title = 'Rent'$q$) = 1, 'H can tick the shared bill');
select t_assert(t_rows($q$update public.household_info set value = '{"a":66000}' where category = 'amount'$q$) = 1, 'H can change the shared bill''s amount');
select t_assert(t_rows($q$update public.appointments set done = true where title like 'Dentist%'$q$) = 0, 'H cannot touch G''s private event');
select t_assert(t_fails($q$update public.appointments set circle_id = null where title = 'School play'$q$), 'H cannot un-share G''s event');
select t_assert(t_fails($q$update public.reminders set circle_id = null where title = 'Rent'$q$), 'H cannot un-share G''s bill');
select t_assert(t_rows($q$delete from public.appointments where title = 'School play'$q$) = 0, 'H cannot hard-delete G''s event');
select t_assert(t_rows($q$update public.appointments set deleted_at = now() where title = 'School play'$q$) = 1, 'H can remove (soft-delete) the shared event');
select t_assert(t_fails($q$insert into public.household_info (user_id, id, label, category, value, circle_id) values (auth.uid(), gen_random_uuid(), 'x', 'spend', '{"p":1}', (select public.my_circle_id()))$q$), 'H cannot share spending either');
-- H sets an amount for a shared bill that G never priced
select set_config('request.jwt.claim.sub', :g, false);
reset role; insert into public.reminders (user_id, id, title, category, remind_date, circle_id)
  select :g, 'b1000000-0000-4000-8000-000000000009', 'Water', 'bill', '2026-12-30', circle_id from public.circle_members where user_id = :g;
set role authenticated; select set_config('request.jwt.claim.sub', :h, false);
insert into public.household_info (user_id, id, label, value, category) values (:h, 'd1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000009', '{"a":4200}', 'amount');
select t_assert((select circle_id is not null from public.household_info where id = 'd1000000-0000-4000-8000-000000000001'), 'an amount H sets for a shared bill joins the circle');
select set_config('request.jwt.claim.sub', :g, false);
select t_assert((select count(*) from public.household_info where label = 'b1000000-0000-4000-8000-000000000009') = 1, 'G sees the amount H set');
select t_assert(t_rows($q$update public.reminders set circle_id = null where title = 'Water'$q$) = 1, 'G un-shares the Water bill');
select t_assert((select count(*) from public.household_info where label = 'b1000000-0000-4000-8000-000000000009' and circle_id is not null) = 0, 'its amount goes private again');
select set_config('request.jwt.claim.sub', :h, false);
select t_assert((select count(*) from public.reminders where title = 'Water') = 0 and (select count(*) from public.household_info where label = 'b1000000-0000-4000-8000-000000000009' and user_id <> :h) = 0, 'H no longer sees the Water bill');

select set_config('request.jwt.claim.sub', :o, false);
select t_assert((select count(*) from public.appointments) = 0 and (select count(*) from public.reminders) = 0 and (select count(*) from public.household_info) = 0, 'an outsider sees none of it');
select t_assert(t_fails($q$update public.reminders set circle_id = (select public.my_circle_id())$q$) or t_rows($q$update public.reminders set done = true$q$) = 0, 'an outsider cannot touch it');

select set_config('request.jwt.claim.sub', :h, false);
select t_assert((public.circle_leave() ->> 'ok')::boolean, 'H leaves');
reset role;
select t_assert((select count(*) from public.appointments where circle_id is not null) = 0 and (select count(*) from public.reminders where circle_id is not null) = 0 and (select count(*) from public.household_info where circle_id is not null) = 0, 'after leaving nothing is shared any more');
select t_assert((select count(*) from public.reminders where user_id = :h) = 0, 'no copies of G''s bills were made for H');
select t_assert((select count(*) from public.household_info where user_id = :g and category in ('spend', 'amount')) = 3, 'G''s money rows are all still G''s');
\echo ALL EVENTS AND BILLS DATABASE CHECKS PASSED
