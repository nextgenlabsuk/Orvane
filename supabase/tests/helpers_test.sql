-- Little Helpers (migration 030). Run on a SCRATCH database after ALL migrations:
--   psql -v ON_ERROR_STOP=1 -d <scratch> -f supabase/tests/helpers_test.sql      (one transaction, rolled back)
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'amy@example.com'), ('bbbbbbbb-0000-4000-8000-00000000000b', 'ben@example.com'),
  ('cccccccc-0000-4000-8000-00000000000c', 'cat@example.com') on conflict do nothing;
grant select, insert, update, delete on public.helpers to authenticated;   -- Supabase gives these by default; the scratch stubs don't
do $t$
declare
  A uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; B uuid := 'bbbbbbbb-0000-4000-8000-00000000000b'; C uuid := 'cccccccc-0000-4000-8000-00000000000c';
  cid uuid; n int; kid uuid := '00000000-0000-4000-8000-0000000005c1';
begin
  insert into public.circles (created_by) values (A) returning id into cid;
  insert into public.circle_members (circle_id, user_id) values (cid, A), (cid, B);

  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  insert into public.helpers (user_id, id, kind, name, emoji, colour, goal, prize, money_pence, star_pence, jobs, circle_id)
    values (A, kid, 'child', 'Sam', '🚀', 'green', 15, 'Toy car', 200, 10, '["Make my bed","Brush teeth"]', cid);
  insert into public.helpers (user_id, id, kind, name, child_id, day, circle_id) values (A, '00000000-0000-4000-8000-0000000005d1', 'star', 'Kind', kid, current_date, cid);
  insert into public.helpers (user_id, id, kind, name, child_id, day, source, circle_id) values (A, '00000000-0000-4000-8000-0000000005d2', 'star', 'Make my bed', kid, current_date, 'job', cid);
  insert into public.helpers (user_id, id, kind, child_id, day, pence) values (A, '00000000-0000-4000-8000-0000000005d3', 'payout', kid, current_date, 150);
  begin insert into public.helpers (user_id, id, kind, name) values (A, gen_random_uuid(), 'child', ''); assert false, 'child without a name'; exception when check_violation then null; end;
  begin insert into public.helpers (user_id, id, kind, name, day) values (A, gen_random_uuid(), 'star', 'x', current_date); assert false, 'star without a child'; exception when check_violation then null; end;
  begin insert into public.helpers (user_id, id, kind, name, child_id, day, source) values (A, gen_random_uuid(), 'star', 'x', kid, current_date, 'bad'); assert false, 'bad source'; exception when check_violation then null; end;
  begin insert into public.helpers (user_id, id, kind, name, goal) values (A, gen_random_uuid(), 'child', 'Big', 500); assert false, 'goal over 100'; exception when check_violation then null; end;
  begin insert into public.helpers (user_id, id, kind, name, jobs) values (A, gen_random_uuid(), 'child', 'Jobs', '"not an array"'); assert false, 'jobs must be an array'; exception when check_violation then null; end;
  begin insert into public.helpers (user_id, id, kind, child_id, day, pence) values (A, gen_random_uuid(), 'payout', kid, current_date, -5); assert false, 'negative payout'; exception when check_violation then null; end;
  begin insert into public.helpers (user_id, id, kind, name) values (B, gen_random_uuid(), 'child', 'As Ben'); assert false, 'insert as someone else'; exception when insufficient_privilege then null; end;

  -- Ben (same circle) sees the shared child and stars, not Amy's private payout row; he can add a star to the shared chart
  perform set_config('request.jwt.claim.sub', B::text, true);
  select count(*) into n from public.helpers; assert n = 3, 'Ben sees the 3 shared rows: ' || n;
  insert into public.helpers (user_id, id, kind, name, child_id, day, circle_id) values (B, '00000000-0000-4000-8000-0000000005e1', 'star', 'Helpful', kid, current_date, cid);
  update public.helpers set goal = 12 where id = kid; get diagnostics n = row_count; assert n = 1, 'Ben can change the shared child';
  delete from public.helpers where id = '00000000-0000-4000-8000-0000000005d1'; get diagnostics n = row_count; assert n = 0, 'only the owner hard-deletes (the app soft-deletes)';
  -- Cat and anon see nothing
  perform set_config('request.jwt.claim.sub', C::text, true);
  select count(*) into n from public.helpers; assert n = 0, 'Cat sees nothing';
  perform set_config('role', 'anon', true);
  begin perform 1 from public.helpers; assert false, 'anon read helpers'; exception when insufficient_privilege then null; end;
  perform set_config('role', 'postgres', true);
  select count(*) into n from public.helpers where synced_at is not null; assert n = 5, 'dm_touch stamps synced_at: ' || n;
  raise notice 'helpers: all checks passed';
end;
$t$;
rollback;
