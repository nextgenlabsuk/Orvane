-- Money on the kitchen display (migration 030). Run on a SCRATCH database after ALL migrations:
--   psql -v ON_ERROR_STOP=1 -d <scratch> -f supabase/tests/display_money_test.sql      (one transaction, rolled back)
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'amy@example.com'), ('cccccccc-0000-4000-8000-00000000000c', 'cat@example.com') on conflict do nothing;
insert into public.entitlements (user_id, plan, status, source) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'premium', 'active', 'manual')
  on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'manual', current_period_end = null;
do $t$
declare
  A uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; C uuid := 'cccccccc-0000-4000-8000-00000000000c';
  T text := 'display-secret-token-0123456789abcdefABCDEF'; code text; r jsonb; i int;
begin
  perform set_config('role', 'anon', true); code := public.display_pair_start(T) ->> 'code';
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.display_pair_approve(code) ->> 'ok')::boolean, 'paired';

  -- off until a PIN is set
  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  assert public.display_money(T) ->> 'error' = 'off', 'off at first';
  assert public.display_money('not-a-real-token-0123456789abcdefABCDEF') ->> 'error' = 'not_paired', 'unknown display refused';

  -- turn on
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  assert public.money_display_set_pin('12a4') ->> 'error' = 'bad_pin', 'PIN must be 4 digits';
  assert (public.money_display_set_pin('4821') ->> 'ok')::boolean, 'PIN set';
  assert (public.money_display_status() ->> 'enabled')::boolean, 'status on';
  assert (public.money_display_put('{"in":278760,"bills":123514,"spending":0,"left":155246,"spare":85760,"toCome":69486,"from":"2026-12-14","to":"2027-01-13","note":"x","bills_list":[1]}'::jsonb) ->> 'ok')::boolean, 'figures saved';

  -- display: on, wrong, right
  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  r := public.display_money(T); assert r ->> 'error' = 'pin' and (r ->> 'enabled')::boolean, 'shows the button: ' || r::text;
  r := public.display_money(T, '1111'); assert r ->> 'error' = 'wrong' and (r ->> 'left')::int = 4, 'wrong PIN: ' || r::text;
  r := public.display_money(T, '4821'); assert (r ->> 'ok')::boolean, 'right PIN: ' || r::text;
  assert (r -> 'figures' ->> 'spare')::int = 85760 and (r -> 'figures' ->> 'from') = '2026-12-14', 'figures come back';
  assert not (r -> 'figures' ? 'note') and not (r -> 'figures' ? 'bills_list'), 'only the known figures are kept';

  -- guessing limit: 5 wrong in 15 minutes locks it, even for the right PIN
  for i in 1..5 loop r := public.display_money(T, '0000'); end loop;
  assert r ->> 'error' = 'wrong' and (r ->> 'left')::int = 0, 'fifth wrong: ' || r::text;
  r := public.display_money(T, '4821'); assert r ->> 'error' = 'locked' and (r ->> 'wait')::int > 0, 'locked: ' || r::text;

  -- tables can't be read directly
  begin perform 1 from public.display_money; assert false, 'anon read display_money'; exception when insufficient_privilege then null; end;
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', C::text, true);
  begin perform 1 from public.display_money; assert false, 'authenticated read display_money'; exception when insufficient_privilege then null; end;
  -- someone else can't change Amy's figures or read them
  assert public.money_display_put('{"in":1}'::jsonb) ->> 'error' = 'off', 'Cat has no row: nothing saved';
  assert public.money_display_get('4821') ->> 'error' = 'off', 'Cat can''t unlock Amy''s figures';

  -- signed in on the display device
  perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.money_display_get('4821') ->> 'ok')::boolean, 'signed-in unlock';

  -- off deletes it
  assert (public.money_display_off() ->> 'ok')::boolean, 'off';
  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  assert public.display_money(T) ->> 'error' = 'off', 'button gone after turning off';
  -- 032: the budget total is kept too
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  perform public.money_display_set_pin('4821');
  perform public.money_display_put('{"in":100,"budget":193000}'::jsonb);
  perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.money_display_get('4821') -> 'figures' ->> 'budget')::int = 193000, '032 keeps budget';
  raise notice 'display_money_test: all passed';
end
$t$;
rollback;
