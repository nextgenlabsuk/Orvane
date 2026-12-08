-- Kitchen Display migration 028 (remove shopping items). Run on a SCRATCH database after ALL migrations:
--   psql -v ON_ERROR_STOP=1 -d <scratch> -f supabase/tests/kitchen_displays_028_test.sql      (one transaction, rolled back)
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
  cid uuid; T text := 'display-secret-token-0123456789abcdefABCDEF'; code text; r jsonb;
begin
  insert into public.circles (created_by) values (A) returning id into cid;
  insert into public.circle_members (circle_id, user_id) values (cid, A), (cid, B);
  insert into public.shopping_items (user_id, id, name, checked, circle_id) values
    (A, '00000000-0000-4000-8000-0000000003a1', 'Milk', false, cid), (B, '00000000-0000-4000-8000-0000000003b1', 'Bread', true, cid),
    (A, '00000000-0000-4000-8000-0000000003a2', 'Eggs', true, cid), (B, '00000000-0000-4000-8000-0000000003b2', 'Ben private got', true, null),
    (C, '00000000-0000-4000-8000-0000000003c1', 'Cat food', true, null);
  perform set_config('role', 'anon', true); code := public.display_pair_start(T) ->> 'code';
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.display_pair_approve(code) ->> 'ok')::boolean, 'paired';
  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  assert (public.display_remove_shopping(T, A, '00000000-0000-4000-8000-0000000003a1') ->> 'ok')::boolean, 'remove my Milk';
  assert public.display_remove_shopping(T, A, '00000000-0000-4000-8000-0000000003a1') ->> 'error' = 'not_found', 'already removed';
  assert public.display_remove_shopping(T, C, '00000000-0000-4000-8000-0000000003c1') ->> 'error' = 'not_found', 'outsider''s item refused';
  assert public.display_remove_shopping(T, B, '00000000-0000-4000-8000-0000000003b2') ->> 'error' = 'not_found', 'partner''s private item refused';
  r := public.display_clear_got(T);
  assert (r ->> 'ok')::boolean and (r ->> 'removed')::int = 2, 'clear got: shared Bread + my Eggs only: ' || r::text;
  r := public.display_data(T);
  assert jsonb_array_length(r -> 'shopping') = 0, 'display list now empty';
  perform set_config('role', 'postgres', true);
  assert (select deleted_at is not null from public.shopping_items where id = '00000000-0000-4000-8000-0000000003a1'), 'soft delete (phones sync it away)';
  assert (select deleted_at is null from public.shopping_items where id = '00000000-0000-4000-8000-0000000003b2') and (select deleted_at is null from public.shopping_items where id = '00000000-0000-4000-8000-0000000003c1'), 'others untouched';
  update public.entitlements set plan = 'free' where user_id = A;
  perform set_config('role', 'anon', true);
  assert public.display_clear_got(T) ->> 'error' = 'not_premium', 'paused without Premium';
  perform set_config('role', 'postgres', true);
  raise notice 'kitchen_displays_028: all checks passed';
end;
$t$;
rollback;
