-- Hivora — circles stage 5 (shared Premium) database test. SCRATCH Postgres only. Needs migration 024 (and the helpers from circles_scratch.sql).
\set ON_ERROR_STOP on
\set p '''33333333-0000-4000-8000-000000000001'''
\set q '''22222222-0000-4000-8000-000000000002'''
\set r '''11111111-0000-4000-8000-000000000003'''
reset role;
insert into auth.users (id) values (:p), (:q), (:r);
select public.dm_grant_lifetime(:p);

select t_assert(public.is_premium(:p::uuid), 'P (lifetime) is Premium');
select t_assert(not public.is_premium(:q::uuid), 'Q is Free before sharing');
select t_assert(not public.is_premium(:r::uuid), 'R (no circle) is Free');

set role authenticated; select set_config('request.jwt.claim.sub', :p, false);
select public.circle_create_invite() ->> 'code' as code \gset
select t_assert(not (public.circle_status() ->> 'partner_premium')::boolean, 'P is told partner_premium false while alone');
select set_config('request.jwt.claim.sub', :q, false);
select t_assert((public.circle_join(:'code') ->> 'ok')::boolean, 'Q joins P''s circle');
select t_assert((public.circle_status() ->> 'partner_premium')::boolean, 'Q is told the partner has Premium');
select set_config('request.jwt.claim.sub', :p, false);
select t_assert(not (public.circle_status() ->> 'partner_premium')::boolean, 'P is told partner_premium false (Q is Free)');
reset role;
select t_assert(public.is_premium(:q::uuid), 'Q is Premium through the circle');
select t_assert(not public.is_premium(:r::uuid), 'R, outside the circle, is still Free');
select t_assert((select plan from public.entitlements where user_id = :q) <> 'premium', 'Q''s own entitlement row was never changed');
select t_assert((select count(*) from public.entitlements where source = 'lifetime') = 1, 'no extra lifetime row was created');

-- a subscription (not lifetime) works the same way, and an ended one gives nothing to anybody
\set s '''00000000-0000-4000-8000-0000000000a1'''
\set t '''00000000-0000-4000-8000-0000000000a2'''
insert into auth.users (id) values (:s), (:t);
update public.entitlements set plan = 'premium', status = 'active', source = 'revenuecat', current_period_end = now() + interval '20 days' where user_id = :s;
set role authenticated; select set_config('request.jwt.claim.sub', :s, false);
select public.circle_create_invite() ->> 'code' as code3 \gset
select set_config('request.jwt.claim.sub', :t, false);
select t_assert((public.circle_join(:'code3') ->> 'ok')::boolean, 'T joins S''s circle');
reset role;
select t_assert(public.is_premium(:t::uuid), 'an active subscription covers the partner');
update public.entitlements set status = 'canceled', current_period_end = now() - interval '1 day' where user_id = :s;
select t_assert(not public.is_premium(:t::uuid) and not public.is_premium(:s::uuid), 'an ended subscription gives Premium to nobody');
update public.entitlements set status = 'active', current_period_end = now() + interval '20 days' where user_id = :s;
select t_assert(public.is_premium(:t::uuid), 'renewed: the partner is covered again');

-- it is not chained: a Premium partner of someone who is only Premium through the circle gives nothing to a third person
select t_assert(not public.is_premium(:r::uuid), 'a third person gets nothing');

-- leaving ends it straight away, for the one who leaves and for nobody else
set role authenticated; select set_config('request.jwt.claim.sub', :q, false);
select t_assert((public.circle_leave() ->> 'ok')::boolean, 'Q leaves');
reset role;
select t_assert(not public.is_premium(:q::uuid), 'Q is Free again after leaving');
select t_assert(public.is_premium(:p::uuid), 'P is still Premium');

-- the Premium person deleting their account ends it too
set role authenticated; select set_config('request.jwt.claim.sub', :p, false);
select public.circle_create_invite() ->> 'code' as code2 \gset
select set_config('request.jwt.claim.sub', :q, false);
select t_assert((public.circle_join(:'code2') ->> 'ok')::boolean, 'Q joins again');
reset role;
select t_assert(public.is_premium(:q::uuid), 'Q is Premium again through the circle');
delete from auth.users where id = :p;
select t_assert(not public.is_premium(:q::uuid), 'when P''s account is deleted Q is Free');
\echo ALL PREMIUM DATABASE CHECKS PASSED
