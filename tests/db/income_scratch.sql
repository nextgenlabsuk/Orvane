-- Hivora — circles stage 4 (pay / income) database test. SCRATCH Postgres only. Needs migration 023 (and the helpers from circles_scratch.sql).
\set ON_ERROR_STOP on
\set j '''66666666-0000-4000-8000-000000000001'''
\set k '''55555555-0000-4000-8000-000000000002'''
\set z '''44444444-0000-4000-8000-000000000003'''
reset role;
insert into auth.users (id) values (:j), (:k), (:z);
insert into public.household_info (user_id, id, label, value, category) values
  (:j, 'e1000000-0000-4000-8000-000000000001', 'Carers allowance', '{"p":8600}', 'income'),
  (:j, 'e1000000-0000-4000-8000-000000000002', 'Wages', '{"p":150000}', 'income'),
  (:j, 'e1000000-0000-4000-8000-000000000003', 'Groceries', '{"p":4000}', 'spend'),
  (:j, 'e1000000-0000-4000-8000-000000000004', 'Food budget', '{"a":30000}', 'budget'),
  (:j, 'e1000000-0000-4000-8000-000000000005', 'Bins', '{"e":"weekly"}', 'chore');

set role authenticated; select set_config('request.jwt.claim.sub', :j, false);
select public.circle_create_invite() ->> 'code' as code \gset
select set_config('request.jwt.claim.sub', :k, false);
select t_assert((public.circle_join(:'code') ->> 'ok')::boolean, 'K joins J''s circle');
select t_assert((select count(*) from public.household_info where category = 'income') = 0, 'joining shares no pay');
select t_assert((public.circle_status() ->> 'income_share')::boolean, 'circle_status says pay sharing is supported');

select set_config('request.jwt.claim.sub', :j, false);
select t_assert(t_rows($q$update public.household_info set circle_id = (select public.my_circle_id()) where label = 'Carers allowance'$q$) = 1, 'J shares one pay item');
select t_assert(t_fails($q$update public.household_info set circle_id = (select public.my_circle_id()) where category = 'spend'$q$), 'spending still cannot be shared');
select t_assert(t_fails($q$update public.household_info set circle_id = (select public.my_circle_id()) where category = 'budget'$q$), 'budgets still cannot be shared');
select t_assert(t_fails($q$insert into public.household_info (user_id, id, label, category, value, circle_id) values (auth.uid(), gen_random_uuid(), 'x', 'spend', '{}', (select public.my_circle_id()))$q$), 'a shared spending row cannot be inserted either');

select set_config('request.jwt.claim.sub', :k, false);
select t_assert((select string_agg(label, ',' order by label) from public.household_info) = 'Bins,Carers allowance', 'K sees the shared pay (and the chore shared on joining), nothing else');
select t_assert(t_rows($q$update public.household_info set value = '{"p":9000}' where label = 'Carers allowance'$q$) = 1, 'K can change the shared pay');
select t_assert(t_fails($q$update public.household_info set circle_id = null where label = 'Carers allowance'$q$), 'K cannot un-share it');
select t_assert(t_fails($q$update public.household_info set category = 'spend' where label = 'Carers allowance'$q$), 'K cannot turn it into a private-kind row inside the circle');
select t_assert(t_rows($q$delete from public.household_info where label = 'Carers allowance'$q$) = 0, 'K cannot hard-delete it');
select t_assert(t_rows($q$update public.household_info set deleted_at = now() where label = 'Carers allowance'$q$) = 1, 'K can remove it (soft-delete)');
select t_assert(t_rows($q$update public.household_info set deleted_at = null where label = 'Carers allowance'$q$) = 1, '...and it can come back');

select set_config('request.jwt.claim.sub', :z, false);
select t_assert((select count(*) from public.household_info) = 0, 'an outsider sees none of it');

select set_config('request.jwt.claim.sub', :j, false);
select t_assert(t_rows($q$update public.household_info set circle_id = null where label = 'Carers allowance'$q$) = 1, 'J un-shares it');
select set_config('request.jwt.claim.sub', :k, false);
select t_assert((select string_agg(label, ',') from public.household_info) = 'Bins', 'it vanishes for K');

select set_config('request.jwt.claim.sub', :j, false);
update public.household_info set circle_id = (select public.my_circle_id()) where label = 'Wages';
select set_config('request.jwt.claim.sub', :k, false);
select t_assert((public.circle_leave() ->> 'ok')::boolean, 'K leaves');
reset role;
select t_assert((select count(*) from public.household_info where circle_id is not null) = 0, 'after leaving nothing is shared');
select t_assert((select count(*) from public.household_info where user_id = :k and category = 'income') = 0, 'no copy of J''s pay was made for K');
select t_assert((select count(*) from public.household_info where user_id = :j and category = 'income') = 2, 'J''s pay is all still J''s');
\echo ALL INCOME DATABASE CHECKS PASSED
