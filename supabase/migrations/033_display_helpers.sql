-- 033: Little Helpers on the kitchen display (Premium, like the rest of the display).
-- * display_helpers(token)          anon: each child (the owner's and their circle's) with this week's stars and today's job ticks.
-- * display_give_star(token, pin, child, name, source)
--                                   anon: give a star (or, for a job already ticked today, untick it) — only with the owner's
--                                   4-digit display PIN (the same PIN as Money on the display, migration 030). 5 wrong PINs
--                                   in 15 minutes locks it, shared with the Money button's counter.
-- * helpers_give_star_pin(pin, …)   signed-in version for a display that's signed in to Hivora instead of paired.
-- * display_version                 now also changes when a star chart changes.
-- Stars are never taken away for behaviour (Luke, 9 Dec): the only removal is unticking a job ticked today.
-- "Today" and "this week" use UK time (Europe/London), Monday to Sunday.

create or replace function public.dm_uk_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/London')::date
$$;

/** PIN check shared by the star functions: ok / off (no PIN set) / wrong / locked. Uses the Money PIN and its attempt counter. */
create or replace function public.dm_pin_check(p_owner uuid, p_who uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.display_money; wrong int; wait_s int;
begin
  select * into m from public.display_money where owner_id = p_owner;
  if m.owner_id is null then return jsonb_build_object('ok', false, 'error', 'no_pin'); end if;
  delete from public.display_money_attempts where at < now() - interval '1 day';
  select count(*), coalesce(extract(epoch from (min(at) + interval '15 minutes' - now()))::int, 0) into wrong, wait_s
    from public.display_money_attempts where who = p_who and at > now() - interval '15 minutes';
  if wrong >= 5 then return jsonb_build_object('ok', false, 'error', 'locked', 'wait', greatest(wait_s, 1)); end if;
  if not public.dm_money_pin_ok(p_pin) or public.dm_money_hash(m.pin_salt, p_pin) <> m.pin_hash then
    insert into public.display_money_attempts (who) values (p_who);
    return jsonb_build_object('ok', false, 'error', 'wrong', 'left', greatest(0, 4 - wrong));
  end if;
  delete from public.display_money_attempts where who = p_who;
  return jsonb_build_object('ok', true);
end;
$$;

/** The star chart as the display shows it, for one owner (+ their circle). */
create or replace function public.dm_helpers_for(p_owner uuid, p_cid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (select public.dm_uk_today() as d), w as (select d - ((extract(isodow from d))::int - 1) as mon, d from t),
  kids as (
    select h.* from public.helpers h
     where h.kind = 'child' and h.deleted_at is null and (h.user_id = p_owner or (p_cid is not null and h.circle_id = p_cid))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', k.id, 'owner', k.user_id, 'name', k.name, 'emoji', k.emoji, 'colour', k.colour, 'goal', coalesce(k.goal, 10), 'prize', k.prize, 'jobs', k.jobs,
      'stars', (select count(*) from public.helpers s, w where s.kind = 'star' and s.deleted_at is null and s.child_id = k.id and s.day between w.mon and w.mon + 6),
      'today', (select count(*) from public.helpers s, w where s.kind = 'star' and s.deleted_at is null and s.child_id = k.id and s.day = w.d),
      'jobs_done', coalesce((select jsonb_agg(distinct s.name) from public.helpers s, w where s.kind = 'star' and s.source = 'job' and s.deleted_at is null and s.child_id = k.id and s.day = w.d), '[]'::jsonb)
    ) order by k.created_at, k.name), '[]'::jsonb)
  from kids k
$$;

/** Give a star (or untick a job ticked today) for a child the owner can see. Assumes the PIN was checked. */
create or replace function public.dm_give_star(p_owner uuid, p_cid uuid, p_child uuid, p_name text, p_source text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k public.helpers; nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 60); src text := case when p_source = 'job' then 'job' else '' end; d date := public.dm_uk_today(); n int;
begin
  select * into k from public.helpers h where h.kind = 'child' and h.deleted_at is null and h.id = p_child
     and (h.user_id = p_owner or (p_cid is not null and h.circle_id = p_cid)) limit 1;
  if k.id is null then return jsonb_build_object('ok', false, 'error', 'no_child'); end if;
  if nm = '' then return jsonb_build_object('ok', false, 'error', 'no_reason'); end if;
  if src = 'job' then
    update public.helpers set deleted_at = now(), updated_at = now()
     where kind = 'star' and source = 'job' and deleted_at is null and child_id = k.id and day = d and lower(name) = lower(nm);
    get diagnostics n = row_count;
    if n > 0 then return jsonb_build_object('ok', true, 'removed', true); end if;
  end if;
  insert into public.helpers (user_id, id, kind, name, child_id, day, source, circle_id)
    values (p_owner, gen_random_uuid(), 'star', nm, k.id, d, src, k.circle_id);
  return jsonb_build_object('ok', true, 'removed', false);
end;
$$;

create or replace function public.display_helpers(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f record;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  return jsonb_build_object('ok', true, 'kids', public.dm_helpers_for(f.owner_id, f.cid),
    'pin', exists (select 1 from public.display_money where owner_id = f.owner_id), 'today', public.dm_uk_today());
end;
$$;

create or replace function public.display_give_star(p_token text, p_pin text, p_child uuid, p_name text, p_source text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f record; c jsonb;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  c := public.dm_pin_check(f.owner_id, f.device_id, p_pin);
  if not (c ->> 'ok')::boolean then return c; end if;
  return public.dm_give_star(f.owner_id, f.cid, p_child, p_name, p_source);
end;
$$;

create or replace function public.helpers_give_star_pin(p_pin text, p_child uuid, p_name text, p_source text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c jsonb;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  if not public.is_premium(uid) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  c := public.dm_pin_check(uid, uid, p_pin);
  if not (c ->> 'ok')::boolean then return c; end if;
  return public.dm_give_star(uid, (select public.my_circle_id()), p_child, p_name, p_source);
end;
$$;

create or replace function public.helpers_pin_status() returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'pin', exists (select 1 from public.display_money where owner_id = auth.uid()))
$$;

-- display_version (from 029) + Little Helpers
create or replace function public.display_version(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; d public.display_devices; v text;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  select * into d from public.display_devices where id = f.device_id;
  select concat_ws('|',
      (select max(synced_at) from public.household_info h where h.category = 'chore' and (h.user_id = f.owner_id or (f.cid is not null and h.circle_id = f.cid))),
      (select max(synced_at) from public.appointments a where a.user_id = f.owner_id or (f.cid is not null and a.circle_id = f.cid)),
      (select max(synced_at) from public.reminders r where r.user_id = f.owner_id or (f.cid is not null and r.circle_id = f.cid)),
      (select max(synced_at) from public.shopping_items s where s.user_id = f.owner_id or (f.cid is not null and s.circle_id = f.cid)),
      (select max(synced_at) from public.meals m where m.user_id = f.owner_id or (f.cid is not null and m.circle_id = f.cid)),
      (select max(synced_at) from public.helpers x where x.user_id = f.owner_id or (f.cid is not null and x.circle_id = f.cid)),
      coalesce(f.cid::text, '-'), d.name, d.night_start, d.night_end, current_date)
    into v;
  return jsonb_build_object('ok', true, 'v', md5(v));
end;
$$;

revoke all on function public.dm_uk_today(), public.dm_pin_check(uuid, uuid, text), public.dm_helpers_for(uuid, uuid), public.dm_give_star(uuid, uuid, uuid, text, text),
  public.display_helpers(text), public.display_give_star(text, text, uuid, text, text), public.helpers_give_star_pin(text, uuid, text, text), public.helpers_pin_status()
  from public, anon, authenticated;
grant execute on function public.display_helpers(text), public.display_give_star(text, text, uuid, text, text) to anon, authenticated;
grant execute on function public.helpers_give_star_pin(text, uuid, text, text), public.helpers_pin_status() to authenticated;
grant execute on function public.display_version(text) to anon, authenticated;
