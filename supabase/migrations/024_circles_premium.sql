-- Orvane — Migration 024: one Premium subscription covers both people in a sharing circle. NOT applied automatically.
-- Needs 020 (circles) and 006 (Premium). Changes ONLY how "is this person Premium?" is answered; no table or policy is touched.
--
--   dm_has_own_premium(uuid)   the previous is_premium logic, unchanged: this person's OWN entitlement is premium
--                              (lifetime, or an active / trialing subscription that has not run out).
--   is_premium(uuid)           now: own Premium, OR the other person in my circle has OWN Premium. It is not chained, so it can
--                              only ever reach one other person (a circle has at most two members, and a person is in one circle).
--                              Everything that asks is_premium (the assistant, reminder limits, morning briefings) follows automatically.
--   circle_status              also reports "partner_premium": true when my partner has their own Premium, so the app can show Premium
--                              and say where it comes from. (It tells you nothing you could not see by being their partner.)
--
-- Nothing is written to anyone's entitlement: the partner never gets a fake subscription row. If the Premium person leaves the circle,
-- deletes their account or their subscription ends, the other person is back on the Free plan straight away (data is untouched).
-- Reverse with supabase/migrations/024_circles_premium_ROLLBACK.sql.example

create or replace function public.dm_has_own_premium(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.entitlements e
    where e.user_id = p_user
      and e.plan = 'premium'
      and (
        e.source = 'lifetime'
        or (e.status in ('active', 'trialing') and (e.current_period_end is null or e.current_period_end > now()))
      )
  );
$$;
revoke all on function public.dm_has_own_premium(uuid) from public, anon, authenticated;
grant execute on function public.dm_has_own_premium(uuid) to service_role;

create or replace function public.is_premium(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.dm_has_own_premium(p_user) or exists (
    select 1
      from public.circle_members me
      join public.circle_members other on other.circle_id = me.circle_id and other.user_id <> me.user_id
     where me.user_id = p_user and public.dm_has_own_premium(other.user_id));
$$;

create or replace function public.circle_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare cid uuid := public.my_circle_id();
begin
  if auth.uid() is null or cid is null then return jsonb_build_object('circle_id', null, 'members', '[]'::jsonb, 'events_bills', true, 'income_share', true, 'partner_premium', false); end if;
  return jsonb_build_object(
    'circle_id', cid,
    'events_bills', true,
    'income_share', true,
    'partner_premium', exists (select 1 from public.circle_members m where m.circle_id = cid and m.user_id <> auth.uid() and public.dm_has_own_premium(m.user_id)),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', coalesce(nullif(p.display_name, ''), 'Your partner'), 'me', m.user_id = auth.uid()) order by m.joined_at)
      from public.circle_members m left join public.profiles p on p.id = m.user_id
      where m.circle_id = cid), '[]'::jsonb),
    'invite_expires_at', (select max(i.expires_at) from public.circle_invites i where i.circle_id = cid and i.expires_at > now())
  );
end;
$$;
revoke all on function public.circle_status() from public, anon;
grant execute on function public.circle_status() to authenticated;
