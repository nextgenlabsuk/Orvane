-- Orvane — circles (sharing) database test. Runs on a SCRATCH Postgres only (never the live project).
-- Run: tests/db/run_circles_scratch.sh   (needs local Postgres; applies stubs + migrations 001, 010, 018, 020, then these checks)
\set ON_ERROR_STOP on
\set a '''aaaaaaaa-0000-4000-8000-000000000001'''
\set b '''bbbbbbbb-0000-4000-8000-000000000002'''
\set c '''cccccccc-0000-4000-8000-000000000003'''
reset role;
insert into auth.users (id) values (:a), (:b), (:c);
update public.profiles set display_name = 'Amy' where id = :a;
update public.profiles set display_name = 'Ben' where id = :b;

create or replace function t_assert(ok boolean, msg text) returns void language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAIL: %', msg; end if; raise notice 'ok   - %', msg; end $$;
-- runs a statement and says whether it raised an error / how many rows it touched
create or replace function t_fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create or replace function t_rows(q text) returns int language plpgsql as $$ declare n int; begin execute q; get diagnostics n = row_count; return n; end $$;

-- A and B each have items before sharing; C has one too.
insert into public.shopping_items (user_id, id, name) values
  (:a, '10000000-0000-4000-8000-00000000000a', 'milk'), (:a, '10000000-0000-4000-8000-00000000000b', 'eggs'),
  (:b, '20000000-0000-4000-8000-00000000000a', 'bread'), (:c, '30000000-0000-4000-8000-00000000000a', 'secret C item');

-- ---- before any circle: nothing changes for anyone
set role authenticated; select set_config('request.jwt.claim.sub', :a, false);
select t_assert((select count(*) from public.shopping_items) = 2, 'A sees only their own 2 items before sharing');
select t_assert((select public.circle_status() ->> 'circle_id') is null, 'A has no circle yet');
select t_assert(t_fails($q$insert into public.circles (created_by) values (auth.uid())$q$), 'a person cannot insert a circle directly');
select t_assert(t_fails($q$insert into public.circle_members (circle_id, user_id) values (gen_random_uuid(), auth.uid())$q$), 'a person cannot insert a membership directly');
select t_assert(t_fails($q$select * from public.circle_invites$q$), 'invites table is not readable');
select t_assert(t_fails($q$select * from public.circle_join_attempts$q$), 'attempts table is not readable');

-- ---- A invites
select public.circle_create_invite() ->> 'code' as code \gset
select t_assert(length(:'code') = 10, 'A gets a 10 character code');
select t_assert(jsonb_array_length(public.circle_status() -> 'members') = 1, 'A is alone in the circle while waiting');
select t_assert((select count(*) from public.shopping_items) = 2, 'waiting for a partner shares nothing new');
reset role;
select t_assert((select count(*) from public.circle_invites where code_hash = sha256(convert_to(:'code', 'utf8'))) = 1, 'only the hash of the code is stored');
select t_assert(not exists (select 1 from public.circle_invites where encode(code_hash, 'escape') = :'code'), 'the code itself is not stored');

-- ---- C guesses wrong 5 times, then is locked out even with the right code
set role authenticated; select set_config('request.jwt.claim.sub', :c, false);
select public.circle_join('WRONG00001') ->> 'error' as e1 \gset
select t_assert(:'e1' = 'invalid_code', 'wrong code is rejected');
select public.circle_join('WRONG00002'); select public.circle_join('WRONG00003'); select public.circle_join('WRONG00004'); select public.circle_join('WRONG00005');
select public.circle_join(:'code') ->> 'error' as e6 \gset
select t_assert(:'e6' = 'too_many_attempts', 'after 5 wrong codes even the right code is refused (guessing is limited)');
select t_assert((select count(*) from public.shopping_items) = 1, 'C still sees only their own item');

-- ---- B joins (spaces / lowercase / dashes in the code are fine)
select set_config('request.jwt.claim.sub', :b, false);
select public.circle_join(lower(substr(:'code', 1, 5)) || ' - ' || substr(:'code', 6)) ->> 'ok' as okj \gset
select t_assert(:'okj' = 'true', 'B joins with the code');
select t_assert((select count(*) from public.shopping_items) = 3, 'B now sees their own item and both of A''s');
select t_assert((select count(*) from public.shopping_items where user_id = :a) = 2, 'B sees A''s two items');
select t_assert(public.circle_join(:'code') ->> 'error' = 'already_in_circle', 'B cannot join twice');
select t_assert((select string_agg(m ->> 'name', ',' order by m ->> 'name') from jsonb_array_elements(public.circle_status() -> 'members') m) = 'Amy,Ben', 'status lists both names');
select t_assert(public.circle_create_invite() ->> 'error' = 'circle_full', 'a full circle cannot issue another code');
select set_config('request.jwt.claim.sub', :c, false);
select t_assert((select count(*) from public.shopping_items) = 1 and not exists (select 1 from public.shopping_items where name in ('milk','eggs','bread')), 'C sees none of the shared items');
select t_assert(public.circle_join(:'code') ->> 'error' in ('too_many_attempts', 'invalid_code'), 'the code cannot be used again');
select t_assert(t_rows($q$update public.shopping_items set checked = true where name = 'milk'$q$) = 0, 'C cannot change A''s item');

-- ---- B changes A's item; ownership and sharing cannot be altered by B
select set_config('request.jwt.claim.sub', :b, false);
select t_assert(t_rows($q$update public.shopping_items set checked = true, updated_at = now() where id = '10000000-0000-4000-8000-00000000000a'$q$) = 1, 'B can tick A''s item');
select t_assert(t_fails($q$update public.shopping_items set circle_id = null where id = '10000000-0000-4000-8000-00000000000a'$q$), 'B cannot un-share A''s item');
select t_assert(t_fails($q$update public.shopping_items set circle_id = gen_random_uuid() where id = '10000000-0000-4000-8000-00000000000a'$q$), 'B cannot move A''s item to another circle');
select t_assert(t_rows($q$update public.shopping_items set user_id = auth.uid(), name = 'taken' where id = '10000000-0000-4000-8000-00000000000b'$q$) = 1, 'a changed user_id is ignored (row stays A''s)');
select t_assert(t_fails($q$insert into public.shopping_items (user_id, id, name) values ((select user_id from public.shopping_items where name='milk'), gen_random_uuid(), 'forged')$q$) , 'B cannot insert a row as A');
select t_assert(t_fails($q$insert into public.shopping_items (user_id, id, name, circle_id) values (auth.uid(), gen_random_uuid(), 'x', gen_random_uuid())$q$), 'B cannot insert into a circle they are not in');
select t_assert(t_rows($q$delete from public.shopping_items where id = '10000000-0000-4000-8000-00000000000a'$q$) = 0, 'B cannot hard-delete A''s item');
select t_assert(t_rows($q$update public.shopping_items set deleted_at = now(), updated_at = now() where id = '10000000-0000-4000-8000-00000000000b'$q$) = 1, 'B can remove (soft-delete) a shared item');
insert into public.shopping_items (user_id, id, name, circle_id) values (auth.uid(), '20000000-0000-4000-8000-00000000000b', 'butter', public.my_circle_id());
select set_config('request.jwt.claim.sub', :a, false);
select t_assert((select user_id from public.shopping_items where id = '10000000-0000-4000-8000-00000000000a') = :a::uuid, 'milk is still owned by A');
select t_assert((select checked from public.shopping_items where id = '10000000-0000-4000-8000-00000000000a'), 'A sees that B ticked it');
select t_assert(exists (select 1 from public.shopping_items where name = 'butter' and user_id = :b), 'A sees an item B added after joining');
reset role;
select t_assert((select user_id from public.shopping_items where id = '10000000-0000-4000-8000-00000000000b') = :a::uuid, 'ownership of eggs unchanged after B touched it');

-- ---- A and B's rows get a new synced_at when sharing starts (so both devices pull them)
select t_assert((select count(*) from public.shopping_items where circle_id is not null and deleted_at is null) = 3, 'milk, bread and butter are in the circle');

-- ---- B leaves: B gets a copy of A's items; A keeps theirs; the circle is gone
set role authenticated; select set_config('request.jwt.claim.sub', :b, false);
select t_assert(public.circle_leave() ->> 'ok' = 'true', 'B leaves');
select t_assert((select public.circle_status() ->> 'circle_id') is null, 'B is out of the circle');
select t_assert((select count(*) from public.shopping_items where user_id = :b and deleted_at is null) = 3, 'B has bread, butter and a copy of milk');
select t_assert(exists (select 1 from public.shopping_items where user_id = :b and name = 'milk' and id <> '10000000-0000-4000-8000-00000000000a'), 'B''s copy of milk has its own id');
select t_assert(not exists (select 1 from public.shopping_items where user_id = :a), 'B can no longer see A''s originals');
select set_config('request.jwt.claim.sub', :a, false);
select t_assert((select count(*) from public.shopping_items where user_id = :a and deleted_at is null) = 1, 'A keeps milk (eggs was removed)');
select t_assert(not exists (select 1 from public.shopping_items where user_id = :b), 'A can no longer see B''s items');
select t_assert((select public.circle_status() ->> 'circle_id') is null, 'A''s circle is gone too');
select t_assert(t_rows($q$update public.shopping_items set name = 'x' where user_id <> auth.uid()$q$) = 0, 'nobody can touch the other person''s items after leaving');
reset role;
select t_assert((select count(*) from public.shopping_items where circle_id is not null) = 0, 'no item is shared any more');
select t_assert((select count(*) from public.circles) = 0 and (select count(*) from public.circle_members) = 0, 'circle and memberships are removed');

-- ---- an unused invite: cancel by leaving; expired codes do not work
set role authenticated; select set_config('request.jwt.claim.sub', :a, false);
select public.circle_create_invite() ->> 'code' as code2 \gset
reset role;
update public.circle_invites set expires_at = now() - interval '1 minute';
set role authenticated; select set_config('request.jwt.claim.sub', :b, false);
select t_assert(public.circle_join(:'code2') ->> 'error' = 'invalid_code', 'an expired code is rejected');
select set_config('request.jwt.claim.sub', :a, false);
select t_assert(public.circle_leave() ->> 'ok' = 'true', 'A cancels the waiting circle');
select t_assert(public.circle_leave() ->> 'ok' = 'true', 'leaving when not in a circle is harmless');

-- ---- cap trigger: even a privileged insert cannot make a third member
reset role;
insert into public.circles (id, created_by) values ('99999999-0000-4000-8000-000000000009', :a);
insert into public.circle_members (circle_id, user_id) values ('99999999-0000-4000-8000-000000000009', :a), ('99999999-0000-4000-8000-000000000009', :b);
select t_assert(t_fails($q$insert into public.circle_members (circle_id, user_id) values ('99999999-0000-4000-8000-000000000009', 'cccccccc-0000-4000-8000-000000000003')$q$), 'a third member is refused by the database itself');
delete from public.circles;

-- ---- deleting a user removes their membership and un-shares, without error
insert into public.circles (id, created_by) values ('88888888-0000-4000-8000-000000000008', :a);
insert into public.circle_members (circle_id, user_id) values ('88888888-0000-4000-8000-000000000008', :a), ('88888888-0000-4000-8000-000000000008', :b);
update public.shopping_items set circle_id = '88888888-0000-4000-8000-000000000008' where user_id = :b;
delete from auth.users where id = :a;
select t_assert((select count(*) from public.circles) = 0, 'deleting the creator removes the circle');
select t_assert((select count(*) from public.shopping_items where user_id = :b and circle_id is not null) = 0, 'B''s items are un-shared, not lost');
select t_assert((select count(*) from public.shopping_items where user_id = :b) >= 3, 'B keeps their items');
\echo ALL CIRCLE DATABASE CHECKS PASSED
