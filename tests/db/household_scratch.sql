-- Orvane — circles stage 2 (household) database test. SCRATCH Postgres only. Runs after circles_scratch.sql (needs migration 021).
\set ON_ERROR_STOP on
\set d '''dddddddd-0000-4000-8000-000000000001'''
\set e '''eeeeeeee-0000-4000-8000-000000000002'''
\set f '''ffffffff-0000-4000-8000-000000000003'''
reset role;
insert into auth.users (id) values (:d), (:e), (:f);
update public.profiles set display_name = 'Dee' where id = :d;
update public.profiles set display_name = 'Eli' where id = :e;

insert into public.household_info (user_id, id, label, value, category) values
  (:d, '1a000000-0000-4000-8000-00000000000a', 'Bins', '{"e":"weekly"}', 'chore'),
  (:d, '1a000000-0000-4000-8000-00000000000b', 'Wifi', 'router', 'note'),
  (:d, '1a000000-0000-4000-8000-00000000000c', 'Salary', '{"p":100000}', 'income'),
  (:d, '1a000000-0000-4000-8000-00000000000d', 'Groceries', '{"p":4000}', 'spend'),
  (:d, '1a000000-0000-4000-8000-00000000000e', 'Birthday', '{"d":"2026-12-25"}', 'date'),
  (:e, '2a000000-0000-4000-8000-00000000000a', 'Hoover', '{"e":"weekly"}', 'chore'),
  (:e, '2a000000-0000-4000-8000-00000000000b', 'Eli pay', '{"p":50000}', 'income'),
  (:f, '3a000000-0000-4000-8000-00000000000a', 'secret F', 'x', 'note');

set role authenticated; select set_config('request.jwt.claim.sub', :d, false);
select t_assert((select count(*) from public.household_info) = 5, 'D sees only their own 5 rows before sharing');
select public.circle_create_invite() ->> 'code' as code \gset
select t_assert(t_fails($q$update public.household_info set circle_id = (select public.my_circle_id()) where category = 'income'$q$), 'D cannot put their own income in a circle');
select t_assert(t_fails($q$update public.household_info set circle_id = (select public.my_circle_id()) where category = 'spend'$q$), 'D cannot put their own spending in a circle');
select t_assert(t_fails($q$insert into public.household_info (user_id, id, label, category, circle_id) values (auth.uid(), gen_random_uuid(), 'x', 'income', (select public.my_circle_id()))$q$), 'D cannot insert a shared income row');
select t_assert(t_rows($q$update public.household_info set circle_id = (select public.my_circle_id()) where category in ('chore','note')$q$) = 2, 'D can share a chore and a note by hand (policy allows the shared kinds)');
reset role; update public.household_info set circle_id = null where user_id = :d;

set role authenticated; select set_config('request.jwt.claim.sub', :e, false);
select t_assert((public.circle_join(:'code') ->> 'ok')::boolean, 'E joins with the code');
reset role;
select t_assert((select count(*) from public.household_info where circle_id is not null) = 4, 'joining shared exactly 4 rows: chores, note and date');
select t_assert(not exists (select 1 from public.household_info where circle_id is not null and category in ('income','spend','budget','amount')), 'no money row was shared by joining');
select t_assert((select count(*) from public.household_info where circle_id is not null and user_id = :e) = 1, 'E''s chore was shared; E''s income was not');

set role authenticated; select set_config('request.jwt.claim.sub', :e, false);
select t_assert((select count(*) from public.household_info) = 5, 'E sees their own 2 rows plus D''s chore, note and date');
select t_assert(not exists (select 1 from public.household_info where label in ('Salary','Groceries')), 'E cannot see D''s income or spending');
select t_assert(not exists (select 1 from public.household_info where label = 'secret F'), 'E cannot see an outsider''s rows');
select t_assert(t_rows($q$update public.household_info set label = 'Bins (Eli ticked)' where label = 'Bins'$q$) = 1, 'E can edit D''s chore');
select t_assert((select user_id from public.household_info where label = 'Bins (Eli ticked)') = :d::uuid, 'D still owns the edited chore');
select t_assert(t_fails($q$update public.household_info set category = 'income' where label = 'Wifi'$q$), 'E cannot turn D''s shared note into money');
select t_assert(t_fails($q$update public.household_info set circle_id = null where label = 'Wifi'$q$), 'E cannot un-share D''s row');
select t_assert(t_fails($q$update public.household_info set circle_id = gen_random_uuid() where label = 'Wifi'$q$), 'E cannot move D''s row to another circle');
select t_assert(t_fails($q$update public.household_info set user_id = auth.uid() where label = 'Wifi'$q$) or (select user_id from public.household_info where label = 'Wifi') = :d::uuid, 'E cannot take ownership of D''s row');
select t_assert(t_rows($q$update public.household_info set label = 'hack' where label in ('Salary','Groceries')$q$) = 0, 'E cannot change D''s money rows');
select t_assert(t_rows($q$delete from public.household_info where label = 'Wifi'$q$) = 0, 'E cannot hard-delete D''s row');
select t_assert(t_rows($q$update public.household_info set deleted_at = now() where label = 'Wifi'$q$) = 1, 'E can remove D''s note (soft delete)');
select t_assert(t_fails($q$insert into public.household_info (user_id, id, label, category, circle_id) values (auth.uid(), gen_random_uuid(), 'x', 'spend', (select public.my_circle_id()))$q$), 'E cannot insert a shared money row');
select t_assert(t_rows($q$insert into public.household_info (user_id, id, label, category, circle_id) values (auth.uid(), gen_random_uuid(), 'Mop', 'chore', (select public.my_circle_id()))$q$) = 1, 'E can add a shared chore');
select t_assert(t_fails($q$insert into public.household_info (user_id, id, label, category) values ('dddddddd-0000-4000-8000-000000000001', gen_random_uuid(), 'forged', 'chore')$q$), 'E cannot insert a row as D');

select set_config('request.jwt.claim.sub', :f, false);
select t_assert((select count(*) from public.household_info) = 1, 'F (outside) sees only their own row');

select set_config('request.jwt.claim.sub', :d, false);
select t_assert(exists (select 1 from public.household_info where label = 'Mop'), 'D sees E''s new shared chore');
select t_assert(not exists (select 1 from public.household_info where label = 'Eli pay'), 'D cannot see E''s income');

-- leaving
select set_config('request.jwt.claim.sub', :e, false);
select t_assert((public.circle_leave() ->> 'ok')::boolean, 'E leaves');
select t_assert((select count(*) from public.household_info where user_id = :e and label in ('Bins (Eli ticked)','Birthday')) = 2, 'E got copies of D''s live chore and date');
select t_assert(not exists (select 1 from public.household_info where user_id = :e and label in ('Wifi','Salary','Groceries')), 'E got no copy of the removed note or of any money');
reset role;
select t_assert((select count(*) from public.household_info where circle_id is not null) = 0, 'every row is un-shared after leaving');
select t_assert((select count(*) from public.household_info where user_id = :d and label in ('Salary','Groceries')) = 2, 'D''s money is untouched');
select t_assert((select count(*) from public.household_info where user_id = :e and category in ('income')) = 1, 'E''s own income is untouched');
\echo ALL HOUSEHOLD DATABASE CHECKS PASSED
