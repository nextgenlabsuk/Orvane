-- Little Helpers on the kitchen display (migration 033). Run on a SCRATCH database after ALL migrations:
--   psql -v ON_ERROR_STOP=1 -d <scratch> -f supabase/tests/display_helpers_test.sql      (one transaction, rolled back)
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'amy@example.com'), ('bbbbbbbb-0000-4000-8000-00000000000b', 'ben@example.com'),
  ('cccccccc-0000-4000-8000-00000000000c', 'cat@example.com') on conflict do nothing;
insert into public.entitlements (user_id, plan, status, source) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'premium', 'active', 'manual')
  on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'manual', current_period_end = null;
grant select, insert, update, delete on public.helpers to authenticated;
do $t$
declare
  A uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; B uuid := 'bbbbbbbb-0000-4000-8000-00000000000b'; C uuid := 'cccccccc-0000-4000-8000-00000000000c';
  cid uuid; T text := 'display-secret-token-0123456789abcdefABCDEF'; code text; r jsonb; kid uuid := '00000000-0000-4000-8000-0000000006c1';
  ella uuid := '00000000-0000-4000-8000-0000000006c2'; other uuid := '00000000-0000-4000-8000-0000000006c3'; n int; d date := public.dm_uk_today();
begin
  insert into public.circles (created_by) values (A) returning id into cid;
  insert into public.circle_members (circle_id, user_id) values (cid, A), (cid, B);
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  insert into public.helpers (user_id, id, kind, name, emoji, goal, prize, jobs, circle_id) values (A, kid, 'child', 'Sam', '🚀', 5, 'Toy car', '["Make my bed"]', cid);
  insert into public.helpers (user_id, id, kind, name, child_id, day, circle_id) values
    (A, gen_random_uuid(), 'star', 'Kind', kid, d, cid), (A, gen_random_uuid(), 'star', 'Old week', kid, d - 8, cid);
  perform set_config('request.jwt.claim.sub', B::text, true);
  insert into public.helpers (user_id, id, kind, name, circle_id) values (B, ella, 'child', 'Ella', cid);       -- Ben's child, shared
  perform set_config('request.jwt.claim.sub', C::text, true);
  insert into public.helpers (user_id, id, kind, name) values (C, other, 'child', 'Not ours');                 -- another family

  -- pair a display to Amy
  perform set_config('role', 'anon', true);
  code := public.display_pair_start(T) ->> 'code';
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.display_pair_approve(code) ->> 'ok')::boolean, 'paired';

  perform set_config('role', 'anon', true);
  r := public.display_helpers(T);
  assert (r ->> 'ok')::boolean and jsonb_array_length(r -> 'kids') = 2, 'display sees Sam and Ella only: ' || r::text;
  assert (r -> 'kids') @> '[{"name":"Sam","stars":1,"today":1,"goal":5}]', 'this week''s stars, not last week''s: ' || (r -> 'kids')::text;
  assert not (r ->> 'pin')::boolean, 'no PIN yet';
  r := public.display_give_star(T, '1234', kid, 'Helpful', '');
  assert r ->> 'error' = 'no_pin', 'no PIN set → no stars from the display: ' || r::text;

  -- Amy sets the display PIN (the Money PIN)
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.money_display_set_pin('2468') ->> 'ok')::boolean, 'pin set';
  assert (public.helpers_pin_status() ->> 'pin')::boolean, 'pin status on';
  perform set_config('role', 'anon', true);
  r := public.display_give_star(T, '0000', kid, 'Helpful', '');
  assert r ->> 'error' = 'wrong' and (r ->> 'left')::int = 4, 'wrong PIN: ' || r::text;
  r := public.display_give_star(T, '2468', kid, 'Helpful', '');
  assert (r ->> 'ok')::boolean and not (r ->> 'removed')::boolean, 'star given: ' || r::text;
  r := public.display_give_star(T, '2468', ella, 'Kind', '');
  assert (r ->> 'ok')::boolean, 'star for the partner''s shared child';
  r := public.display_give_star(T, '2468', other, 'Kind', '');
  assert r ->> 'error' = 'no_child', 'not another family''s child: ' || r::text;
  r := public.display_give_star(T, '2468', kid, '   ', '');
  assert r ->> 'error' = 'no_reason', 'needs a reason';
  -- jobs: tick, then untick the same day
  r := public.display_give_star(T, '2468', kid, 'Make my bed', 'job'); assert not (r ->> 'removed')::boolean, 'job ticked';
  assert (public.display_helpers(T) -> 'kids') @> '[{"name":"Sam","stars":3,"jobs_done":["Make my bed"]}]', 'job counted: ' || (public.display_helpers(T) -> 'kids')::text;
  r := public.display_give_star(T, '2468', kid, 'Make my bed', 'job'); assert (r ->> 'removed')::boolean, 'job unticked';
  assert (public.display_helpers(T) -> 'kids') @> '[{"name":"Sam","stars":2,"jobs_done":[]}]', 'job star gone';
  -- rows land under Amy with the child's circle, so both phones see them
  perform set_config('role', 'postgres', true);
  select count(*) into n from public.helpers where kind = 'star' and user_id = A and circle_id = cid and deleted_at is null and day = d; assert n = 3, 'stars saved under Amy, shared: ' || n;
  -- lockout after 5 wrong PINs
  perform set_config('role', 'anon', true);
  for i in 1..5 loop r := public.display_give_star(T, '9999', kid, 'x', ''); end loop;
  assert r ->> 'error' = 'locked' or (r ->> 'error' = 'wrong' and (r ->> 'left')::int = 0), 'locks: ' || r::text;
  r := public.display_give_star(T, '2468', kid, 'Helpful', ''); assert r ->> 'error' = 'locked', 'still locked with the right PIN';
  -- version changes when stars change; anon can't read the table
  begin perform 1 from public.helpers; assert false, 'anon read helpers'; exception when insufficient_privilege then null; end;
  -- signed-in display
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  perform set_config('role', 'postgres', true); delete from public.display_money_attempts; perform set_config('role', 'authenticated', true);
  r := public.helpers_give_star_pin('2468', kid, 'Tidied up', ''); assert (r ->> 'ok')::boolean, 'signed-in give: ' || r::text;
  perform set_config('request.jwt.claim.sub', C::text, true);
  r := public.helpers_give_star_pin('2468', kid, 'x', ''); assert r ->> 'error' in ('not_premium', 'no_pin'), 'Cat can''t: ' || r::text;
  perform set_config('role', 'postgres', true);
  raise notice 'display_helpers: all checks passed';
end;
$t$;
rollback;
