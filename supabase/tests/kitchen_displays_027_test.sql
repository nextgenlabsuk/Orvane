-- Kitchen Display migration 027 (full shopping list, change check, Premium). Run on a SCRATCH database after ALL migrations (incl. 027):
--   psql -v ON_ERROR_STOP=1 -d <scratch> -f supabase/tests/kitchen_displays_027_test.sql
-- One transaction, rolled back at the end. Stops at the first failed check.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'amy@example.com'), ('bbbbbbbb-0000-4000-8000-00000000000b', 'ben@example.com'),
  ('cccccccc-0000-4000-8000-00000000000c', 'cat@example.com') on conflict do nothing;
insert into public.entitlements (user_id, plan, status, source) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'premium', 'active', 'manual')
  on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'manual', current_period_end = null;

do $t$
declare
  A uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; B uuid := 'bbbbbbbb-0000-4000-8000-00000000000b'; C uuid := 'cccccccc-0000-4000-8000-00000000000c';
  cid uuid; T text := 'display-secret-token-0123456789abcdefABCDEF'; TB text := 'bens-display-secret-0123456789abcdefABCDEF'; TC text := 'cats-display-secret-0123456789abcdefABCDEF';
  r jsonb; code text; v1 text; v2 text;
begin
  insert into public.circles (created_by) values (A) returning id into cid;
  insert into public.circle_members (circle_id, user_id) values (cid, A), (cid, B);
  insert into public.shopping_items (user_id, id, name, circle_id) values
    (B, '00000000-0000-4000-8000-0000000003b1', 'Bread', cid), (B, '00000000-0000-4000-8000-0000000003b2', 'Ben private', null),
    (C, '00000000-0000-4000-8000-0000000003c1', 'Cat food', null);

  -- pairing needs Premium: Amy has it, Ben gets it through Amy, Cat has none
  perform set_config('role', 'anon', true); code := public.display_pair_start(T) ->> 'code';
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', C::text, true);
  assert public.display_pair_approve(code) ->> 'error' = 'premium_required', 'Cat (Free) can''t pair a display';
  perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.display_pair_approve(code, 'Kitchen') ->> 'ok')::boolean, 'Amy (Premium) can';
  perform set_config('role', 'anon', true); code := public.display_pair_start(TB) ->> 'code';
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', B::text, true);
  assert (public.display_pair_approve(code, 'Ben''s') ->> 'ok')::boolean, 'Ben is covered by Amy''s Premium';
  begin
    perform set_config('role', 'anon', true);
    perform public.display_pair_approve('123456'); assert false, 'anon approved';
  exception when insufficient_privilege then null; end;

  -- tap shopping items
  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  v1 := public.display_version(T) ->> 'v';
  assert v1 ~ '^[0-9a-f]{32}$', 'version is a short fingerprint';
  assert v1 = public.display_version(T) ->> 'v', 'same when nothing changed';
  assert (public.display_set_shopping(T, B, '00000000-0000-4000-8000-0000000003b1', true) ->> 'ok')::boolean, 'tick partner''s shared item (got it)';
  perform set_config('role', 'postgres', true);
  assert (select checked from public.shopping_items where id = '00000000-0000-4000-8000-0000000003b1'), 'saved';
  update public.shopping_items set synced_at = clock_timestamp() + interval '1 second' where id = '00000000-0000-4000-8000-0000000003b1';   -- the touch trigger stamps this too; force it for the check
  perform set_config('role', 'anon', true);
  v2 := public.display_version(T) ->> 'v';
  assert v2 <> v1, 'version changes when the list changes';
  assert (public.display_set_shopping(T, B, '00000000-0000-4000-8000-0000000003b1', false) ->> 'ok')::boolean, 'untick (need it again)';
  assert public.display_set_shopping(T, B, '00000000-0000-4000-8000-0000000003b2', true) ->> 'error' = 'not_found', 'partner''s private item refused';
  assert public.display_set_shopping(T, C, '00000000-0000-4000-8000-0000000003c1', true) ->> 'error' = 'not_found', 'outsider''s item refused';
  assert public.display_set_shopping(T, B, '00000000-0000-4000-8000-0000000003b1', null) ->> 'error' = 'bad_value', 'null refused';
  assert public.display_set_shopping(TC, B, '00000000-0000-4000-8000-0000000003b1', true) ->> 'error' = 'not_paired', 'unpaired refused';
  perform set_config('role', 'postgres', true);
  assert (select name = 'Bread' and user_id = B and circle_id = cid from public.shopping_items where id = '00000000-0000-4000-8000-0000000003b1'), 'only checked changed';

  -- Premium ends: displays pause (data kept), then come back
  update public.entitlements set plan = 'free' where user_id = A;
  perform set_config('role', 'anon', true);
  r := public.display_data(T);
  assert r ->> 'error' = 'not_premium' and r -> 'device' ->> 'name' = 'Kitchen' and r -> 'chores' is null, 'no Premium: paused, nothing of theirs sent';
  assert public.display_data(TB) ->> 'error' = 'not_premium', 'Ben''s display pauses too (his cover was Amy)';
  assert public.display_version(T) ->> 'error' = 'not_premium', 'version paused';
  assert public.display_set_shopping(T, B, '00000000-0000-4000-8000-0000000003b1', true) ->> 'error' = 'not_premium', 'tap paused';
  assert public.display_add_shopping(T, 'Milk') ->> 'error' = 'not_premium', 'add paused';
  assert public.display_add_event(T, 'X', current_date, null) ->> 'error' = 'not_premium', 'event paused';
  assert public.display_set_chore(T, A, gen_random_uuid(), '{}') ->> 'error' = 'not_premium', 'chore paused';
  perform set_config('role', 'postgres', true);
  assert (select count(*) from public.display_devices) = 2, 'displays are kept';
  update public.entitlements set plan = 'premium' where user_id = A;
  perform set_config('role', 'anon', true);
  assert (public.display_data(T) ->> 'ok')::boolean, 'Premium back: display back';
  perform set_config('role', 'postgres', true);
  raise notice 'kitchen_displays_027: all checks passed';
end;
$t$;
rollback;
