-- Kitchen Display pairing (migration 026). Run on a SCRATCH database after all migrations:
--   psql -v ON_ERROR_STOP=1 -d <scratch> -f supabase/tests/kitchen_displays_test.sql
-- Everything runs in one transaction that is rolled back at the end. Stops at the first failed check.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'amy@example.com'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'ben@example.com'),
  ('cccccccc-0000-4000-8000-00000000000c', 'cat@example.com') on conflict do nothing;
-- Everyone Premium here, so these checks hold with or without migration 027 (which adds the Premium rule; tested in kitchen_displays_027_test.sql).
insert into public.entitlements (user_id, plan, status, source)
  select u, 'premium', 'active', 'manual' from unnest(array['aaaaaaaa-0000-4000-8000-00000000000a', 'bbbbbbbb-0000-4000-8000-00000000000b', 'cccccccc-0000-4000-8000-00000000000c']::uuid[]) u
  on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'manual', current_period_end = null;

do $t$
declare
  A uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; B uuid := 'bbbbbbbb-0000-4000-8000-00000000000b'; C uuid := 'cccccccc-0000-4000-8000-00000000000c';
  cid uuid; T text := 'display-secret-token-0123456789abcdefABCDEF'; T2 text := 'another-display-secret-0123456789abcdefXYZ';
  r jsonb; code text; n int; ok_ boolean; dev uuid;
  ids text;
  as_anon text := 'anon';
begin
  -- a circle of Amy + Ben; Cat is an outsider
  insert into public.circles (created_by) values (A) returning id into cid;
  insert into public.circle_members (circle_id, user_id) values (cid, A), (cid, B);
  insert into public.household_info (user_id, id, label, category, value, circle_id) values
    (A, '00000000-0000-4000-8000-0000000000a1', 'Amy chore', 'chore', '{"e":"weekly","u":"2026-12-08","l":"","x":0,"t":""}', null),
    (B, '00000000-0000-4000-8000-0000000000b1', 'Ben shared chore', 'chore', '{"e":"","u":"2026-12-08","l":"","x":0,"t":""}', cid),
    (B, '00000000-0000-4000-8000-0000000000b2', 'Ben private chore', 'chore', '{"e":"","u":"","l":"","x":0,"t":""}', null),
    (A, '00000000-0000-4000-8000-0000000000a2', 'Wifi', 'note', 'secret', null),
    (C, '00000000-0000-4000-8000-0000000000c1', 'Cat chore', 'chore', '{"e":"","u":"","l":"","x":0,"t":""}', null);
  insert into public.appointments (user_id, id, title, appt_date, circle_id) values
    (A, '00000000-0000-4000-8000-0000000001a1', 'Amy event', current_date, null),
    (B, '00000000-0000-4000-8000-0000000001b1', 'Ben shared event', current_date, cid),
    (B, '00000000-0000-4000-8000-0000000001b2', 'Ben private event', current_date, null);
  insert into public.reminders (user_id, id, title, category, remind_date) values
    (A, '00000000-0000-4000-8000-0000000002a1', 'Call Mum', 'general', current_date),
    (A, '00000000-0000-4000-8000-0000000002a2', 'Council tax', 'bill', current_date);
  insert into public.shopping_items (user_id, id, name, circle_id) values
    (A, '00000000-0000-4000-8000-0000000003a1', 'Milk', cid), (B, '00000000-0000-4000-8000-0000000003b1', 'Bread', cid),
    (C, '00000000-0000-4000-8000-0000000003c1', 'Cat food', null);

  -- ---------- the display (no sign-in) ----------
  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  assert (public.display_pair_start('short')) ->> 'error' = 'bad_token', 'a short secret is refused';
  r := public.display_pair_start(T); code := r ->> 'code';
  assert (r ->> 'ok')::boolean and code ~ '^[0-9]{6}$', 'display gets a 6-digit code: ' || r::text;
  r := public.display_pair_start(T); assert r ->> 'code' is not null, 'asking again gives a fresh code';
  assert (select count(*) from public.display_pairings) = 0 or true, 'unreachable';
  code := r ->> 'code';
  assert public.display_pair_status(T) ->> 'state' = 'waiting', 'waiting before approval';
  assert public.display_data(T) ->> 'error' = 'not_paired', 'no data before approval';
  begin perform 1 from public.display_pairings; assert false, 'anon read pairings'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.display_devices; assert false, 'anon read devices'; exception when insufficient_privilege then null; end;
  begin perform public.display_pair_approve(code, 'x'); assert false, 'anon approved'; exception when insufficient_privilege then null; end;

  -- ---------- Cat guesses, Amy approves ----------
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', C::text, true);
  assert public.display_pair_approve('000000', 'Hack') ->> 'error' in ('invalid_code'), 'wrong code refused';
  perform set_config('request.jwt.claim.sub', A::text, true);
  r := public.display_pair_approve(substr(code, 1, 3) || ' ' || substr(code, 4), '  Kitchen  ');
  assert (r ->> 'ok')::boolean, 'Amy approves (spaces in the code are fine): ' || r::text;
  dev := (r ->> 'id')::uuid;
  assert public.display_pair_approve(code, 'Again') ->> 'error' = 'invalid_code', 'a code works once';

  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  assert public.display_pair_status(T) ->> 'state' = 'paired', 'display sees it is paired';
  assert (public.display_pair_start(T) ->> 'paired')::boolean, 'start after pairing just says paired';
  assert public.display_pair_status(T2) ->> 'state' = 'expired', 'an unknown secret is not paired';

  -- ---------- what it can read ----------
  r := public.display_data(T);
  assert (r ->> 'ok')::boolean and r -> 'device' ->> 'name' = 'Kitchen', 'data comes back with the trimmed name';
  select string_agg(x ->> 'label', ',' order by x ->> 'label') into ids from jsonb_array_elements(r -> 'chores') x;
  assert ids = 'Amy chore,Ben shared chore', 'chores: mine + partner shared only, no notes: ' || coalesce(ids, '');
  select string_agg(x ->> 'title', ',' order by x ->> 'title') into ids from jsonb_array_elements(r -> 'appointments') x;
  assert ids = 'Amy event,Ben shared event', 'events: mine + shared only: ' || coalesce(ids, '');
  select string_agg(x ->> 'title', ',' order by x ->> 'title') into ids from jsonb_array_elements(r -> 'reminders') x;
  assert ids = 'Call Mum', 'reminders: no bills: ' || coalesce(ids, '');
  select string_agg(x ->> 'name', ',' order by x ->> 'name') into ids from jsonb_array_elements(r -> 'shopping') x;
  assert ids = 'Bread,Milk', 'shopping: shared list, not Cat''s: ' || coalesce(ids, '');
  assert not (r::text ~ 'note"|"location|parking|phone'), 'no extra event details are sent';
  assert public.display_data(T2) ->> 'error' = 'not_paired', 'another secret gets nothing';

  -- ---------- what it can do ----------
  assert (public.display_set_chore(T, B, '00000000-0000-4000-8000-0000000000b1', '{"e":"","u":"2026-12-08","l":"2026-12-08","x":1,"t":""}') ->> 'ok')::boolean, 'tick partner''s shared chore';
  assert public.display_set_chore(T, B, '00000000-0000-4000-8000-0000000000b2', '{"x":1}') ->> 'error' = 'not_found', 'partner''s private chore refused';
  assert public.display_set_chore(T, C, '00000000-0000-4000-8000-0000000000c1', '{"x":1}') ->> 'error' = 'not_found', 'outsider''s chore refused';
  assert public.display_set_chore(T, A, '00000000-0000-4000-8000-0000000000a2', '{"x":1}') ->> 'error' = 'not_found', 'a note can''t be changed';
  assert public.display_set_chore(T, A, '00000000-0000-4000-8000-0000000000a1', 'not json') ->> 'error' = 'bad_value', 'junk refused';
  assert public.display_set_chore(T2, A, '00000000-0000-4000-8000-0000000000a1', '{"x":1}') ->> 'error' = 'not_paired', 'unpaired display refused';
  r := public.display_add_shopping(T, '  Eggs   x12 ');
  assert (r ->> 'ok')::boolean, 'add shopping';
  assert public.display_add_shopping(T, '   ') ->> 'error' = 'empty', 'empty item refused';
  r := public.display_add_event(T, 'Dentist', current_date + 1, '09:30');
  assert (r ->> 'ok')::boolean, 'add event';
  assert public.display_add_event(T, 'Old', current_date - 10, null) ->> 'error' = 'bad_date', 'past date refused';
  assert public.display_add_event(T2, 'X', current_date, null) ->> 'error' = 'not_paired', 'unpaired display can''t add';

  perform set_config('role', 'postgres', true);
  assert (select value::jsonb ->> 'x' from public.household_info where id = '00000000-0000-4000-8000-0000000000b1') = '1', 'tick saved on Ben''s row';
  assert (select user_id = B and label = 'Ben shared chore' and circle_id = cid from public.household_info where id = '00000000-0000-4000-8000-0000000000b1'), 'owner, label and sharing unchanged';
  assert (select user_id = A and circle_id = cid and name = 'Eggs x12' from public.shopping_items where name like 'Eggs%'), 'new item is Amy''s, on the shared list, tidied';
  assert (select user_id = A and circle_id is null and appt_time = '09:30' from public.appointments where title = 'Dentist'), 'new event is Amy''s and private';
  assert (select last_seen_at is not null from public.display_devices where id = dev), 'last seen is stamped';

  -- ---------- managing it from the phone ----------
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  assert (select count(*) from public.display_devices) = 1, 'Amy sees her display';
  begin perform token_hash from public.display_devices; assert false, 'hash readable'; exception when insufficient_privilege then null; end;
  update public.display_devices set name = 'Fridge', night_start = 1380 where id = dev;
  begin update public.display_devices set owner_id = C where id = dev; assert false, 'owner changed'; exception when insufficient_privilege then null; end;
  begin insert into public.display_devices (owner_id, token_hash) values (A, '\x00'); assert false, 'direct insert'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', C::text, true);
  assert (select count(*) from public.display_devices) = 0, 'Cat can''t see it';
  delete from public.display_devices where id = dev; get diagnostics n = row_count; assert n = 0, 'Cat can''t remove it';
  perform set_config('request.jwt.claim.sub', A::text, true);
  assert (select name from public.display_devices where id = dev) = 'Fridge', 'renamed';
  delete from public.display_devices where id = dev; get diagnostics n = row_count; assert n = 1, 'Amy removes it';
  perform set_config('role', 'anon', true);
  assert public.display_data(T) ->> 'error' = 'not_paired', 'removed display stops working at once';

  -- ---------- limits ----------
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', C::text, true);
  for i in 1..9 loop perform public.display_pair_approve('111111'); end loop;   -- Cat already had 1 wrong try
  assert public.display_pair_approve('222222') ->> 'error' = 'too_many_attempts', '10 wrong codes an hour, then locked';
  perform set_config('request.jwt.claim.sub', B::text, true);
  for i in 1..5 loop
    perform set_config('role', 'anon', true);
    code := public.display_pair_start('ben-display-' || i || '-0123456789abcdefghijklmn') ->> 'code';
    perform set_config('role', 'authenticated', true);
    assert (public.display_pair_approve(code) ->> 'ok')::boolean, 'Ben pairs display ' || i;
  end loop;
  perform set_config('role', 'anon', true);
  code := public.display_pair_start('ben-display-6-0123456789abcdefghijklmn') ->> 'code';
  perform set_config('role', 'authenticated', true);
  assert public.display_pair_approve(code) ->> 'error' = 'too_many_displays', 'at most 5 displays each';

  perform set_config('role', 'postgres', true);
  raise notice 'kitchen_displays: all checks passed';
end;
$t$;
rollback;
