-- Meal planner (migration 029). Run on a SCRATCH database after ALL migrations:
--   psql -v ON_ERROR_STOP=1 -d <scratch> -f supabase/tests/meals_test.sql      (one transaction, rolled back)
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'amy@example.com'), ('bbbbbbbb-0000-4000-8000-00000000000b', 'ben@example.com'),
  ('cccccccc-0000-4000-8000-00000000000c', 'cat@example.com') on conflict do nothing;
insert into public.entitlements (user_id, plan, status, source) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'premium', 'active', 'manual')
  on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'manual', current_period_end = null;
grant select, insert, update, delete on public.meals to authenticated;   -- Supabase gives these by default; the scratch stubs don't
do $t$
declare
  A uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; B uuid := 'bbbbbbbb-0000-4000-8000-00000000000b'; C uuid := 'cccccccc-0000-4000-8000-00000000000c';
  cid uuid; n int; T text := 'display-secret-token-0123456789abcdefABCDEF'; code text; r jsonb;
begin
  insert into public.circles (created_by) values (A) returning id into cid;
  insert into public.circle_members (circle_id, user_id) values (cid, A), (cid, B);

  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  insert into public.meals (user_id, id, kind, title, ingredients, circle_id) values (A, '00000000-0000-4000-8000-0000000004a1', 'recipe', 'Fish pie', '["Fish pie mix","Potatoes","Milk"]', cid);
  insert into public.meals (user_id, id, kind, title, day, slot, note, recipe_id, circle_id) values
    (A, '00000000-0000-4000-8000-0000000004a2', 'plan', 'Fish pie', current_date, 'dinner', 'Defrost the fish', '00000000-0000-4000-8000-0000000004a1', cid),
    (A, '00000000-0000-4000-8000-0000000004a3', 'plan', 'Porridge', current_date + 1, 'breakfast', '', null, null),
    (A, '00000000-0000-4000-8000-0000000004a4', 'plan', 'Old dinner', current_date - 7, 'dinner', '', null, cid);
  begin insert into public.meals (user_id, id, kind, title) values (A, gen_random_uuid(), 'plan', 'No day'); assert false, 'plan without a day accepted'; exception when check_violation then null; end;
  begin insert into public.meals (user_id, id, kind, title, day, slot) values (A, gen_random_uuid(), 'plan', 'X', current_date, 'supper'); assert false, 'bad slot'; exception when check_violation then null; end;
  begin insert into public.meals (user_id, id, kind, title) values (A, gen_random_uuid(), 'recipe', ''); assert false, 'empty title'; exception when check_violation then null; end;
  begin insert into public.meals (user_id, id, kind, title) values (B, gen_random_uuid(), 'recipe', 'As Ben'); assert false, 'insert as someone else'; exception when insufficient_privilege then null; end;

  -- Ben (same circle) sees and changes the shared ones, not Amy's private porridge
  perform set_config('request.jwt.claim.sub', B::text, true);
  select count(*) into n from public.meals; assert n = 3, 'Ben sees the 3 shared meals: ' || n;
  update public.meals set title = 'Fish pie (big)' where id = '00000000-0000-4000-8000-0000000004a2'; get diagnostics n = row_count; assert n = 1, 'Ben can change a shared meal';
  update public.meals set title = 'nope' where id = '00000000-0000-4000-8000-0000000004a3'; get diagnostics n = row_count; assert n = 0, 'not Amy''s private one';
  delete from public.meals where id = '00000000-0000-4000-8000-0000000004a2'; get diagnostics n = row_count; assert n = 0, 'only the owner hard-deletes (the app soft-deletes)';
  -- Cat sees nothing
  perform set_config('request.jwt.claim.sub', C::text, true);
  select count(*) into n from public.meals; assert n = 0, 'Cat sees nothing';
  perform set_config('role', 'anon', true);
  begin perform 1 from public.meals; assert false, 'anon read meals'; exception when insufficient_privilege then null; end;

  -- the kitchen display gets today's/tomorrow's planned meals (not saved meals, not last week's)
  code := public.display_pair_start(T) ->> 'code';
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.display_pair_approve(code) ->> 'ok')::boolean, 'paired';
  perform set_config('role', 'anon', true);
  r := public.display_data(T);
  assert jsonb_array_length(r -> 'meals') = 2, 'display gets 2 planned meals: ' || (r -> 'meals')::text;
  assert (r -> 'meals') @> '[{"title":"Fish pie (big)","slot":"dinner","note":"Defrost the fish"}]', 'with the title, slot and note';
  assert not ((r -> 'meals')::text like '%Old dinner%') and not ((r -> 'meals')::text like '%ingredients%'), 'no old meals, no ingredients';
  perform set_config('role', 'postgres', true);
  raise notice 'meals: all checks passed';
end;
$t$;
rollback;
