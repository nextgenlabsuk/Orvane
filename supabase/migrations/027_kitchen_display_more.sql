-- Hivora — Migration 027: Kitchen Display, Stages 4 + 6 and the full shopping list. NOT applied automatically: Luke types "Deploy" first.
--
--   display_set_shopping   tap an item on the display: "need it" / "got it" (only items the display can see; only `checked` changes)
--   display_version        a tiny fingerprint of everything the display shows. The display asks every ~10 s and only fetches
--                          everything again when it changes (so a change on a phone shows up within seconds, cheaply)
--   Premium                Kitchen Display is a Premium feature; a Premium partner covers both (public.is_premium, migration 024).
--                          Approving a display needs Premium; a display whose owner is no longer Premium shows a "paused" screen
--                          (nothing is deleted; it comes back when Premium does).
-- Reverse with supabase/migrations/027_kitchen_display_more_ROLLBACK.sql.example (puts the 026 versions back).

-- --------------------------------------------------------------------------
-- tap a shopping item
-- --------------------------------------------------------------------------
create or replace function public.display_set_shopping(p_token text, p_owner uuid, p_id uuid, p_checked boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; n int;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  if p_checked is null then return jsonb_build_object('ok', false, 'error', 'bad_value'); end if;
  update public.shopping_items set checked = p_checked, updated_at = now()
   where user_id = p_owner and id = p_id and deleted_at is null
     and (user_id = f.owner_id or (f.cid is not null and circle_id = f.cid));
  get diagnostics n = row_count;
  return case when n = 1 then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'error', 'not_found') end;
end;
$$;

-- --------------------------------------------------------------------------
-- has anything changed? (synced_at is stamped on every insert/update, including soft deletes)
-- --------------------------------------------------------------------------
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
      coalesce(f.cid::text, '-'), d.name, d.night_start, d.night_end)
    into v;
  return jsonb_build_object('ok', true, 'v', md5(v));
end;
$$;

-- --------------------------------------------------------------------------
-- Premium: approving needs it (own or partner's), and a display only shows things while its owner has it
-- --------------------------------------------------------------------------
create or replace function public.display_pair_approve(p_code text, p_name text default 'Kitchen display')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); norm text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g'); h bytea;
        nm text := left(btrim(coalesce(p_name, '')), 40); new_id uuid;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  if not public.is_premium(uid) then return jsonb_build_object('ok', false, 'error', 'premium_required'); end if;
  delete from public.display_pair_attempts where at < now() - interval '1 day';
  if (select count(*) from public.display_pair_attempts where user_id = uid and at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  if (select count(*) from public.display_devices where owner_id = uid) >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many_displays');
  end if;
  delete from public.display_pairings where expires_at < now();      -- an expired code counts as a wrong one
  delete from public.display_pairings where code = norm and expires_at >= now() returning token_hash into h;
  if h is null then
    insert into public.display_pair_attempts (user_id) values (uid);
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  insert into public.display_devices (owner_id, token_hash, name) values (uid, h, coalesce(nullif(nm, ''), 'Kitchen display'))
    returning id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id);
end;
$$;

-- display_data: same as 026, plus the Premium check
create or replace function public.display_data(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; d public.display_devices; cid uuid; uid uuid;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  select * into d from public.display_devices where id = f.device_id;
  if not public.is_premium(f.owner_id) then
    return jsonb_build_object('ok', false, 'error', 'not_premium', 'device', jsonb_build_object('id', d.id, 'name', d.name, 'night_start', d.night_start, 'night_end', d.night_end));
  end if;
  uid := f.owner_id; cid := f.cid;
  return jsonb_build_object('ok', true,
    'device', jsonb_build_object('id', d.id, 'name', d.name, 'night_start', d.night_start, 'night_end', d.night_end),
    'chores', coalesce((select jsonb_agg(jsonb_build_object('user_id', h.user_id, 'id', h.id, 'label', h.label, 'category', h.category, 'value', h.value,
                 'circle_id', h.circle_id, 'created_at', h.created_at, 'updated_at', h.updated_at))
               from public.household_info h
              where h.deleted_at is null and h.category = 'chore' and (h.user_id = uid or (cid is not null and h.circle_id = cid))), '[]'::jsonb),
    'appointments', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'id', a.id, 'title', a.title, 'appt_date', a.appt_date, 'appt_time', a.appt_time,
                 'repeat_rule', a.repeat_rule, 'done', a.done, 'circle_id', a.circle_id, 'created_at', a.created_at, 'updated_at', a.updated_at))
               from public.appointments a
              where a.deleted_at is null and (a.user_id = uid or (cid is not null and a.circle_id = cid))), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'id', r.id, 'title', r.title, 'category', r.category, 'remind_date', r.remind_date,
                 'remind_time', r.remind_time, 'repeat_rule', r.repeat_rule, 'done', r.done, 'circle_id', r.circle_id, 'created_at', r.created_at, 'updated_at', r.updated_at))
               from public.reminders r
              where r.deleted_at is null and r.category <> 'bill' and (r.user_id = uid or (cid is not null and r.circle_id = cid))), '[]'::jsonb),
    'shopping', coalesce((select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'id', s.id, 'name', s.name, 'quantity', s.quantity, 'checked', s.checked,
                 'circle_id', s.circle_id, 'created_at', s.created_at, 'updated_at', s.updated_at))
               from public.shopping_items s
              where s.deleted_at is null and (s.user_id = uid or (cid is not null and s.circle_id = cid))), '[]'::jsonb),
    'home', (select jsonb_build_object('name', p.home_name, 'lat', p.home_lat, 'lon', p.home_lon) from public.user_preferences p where p.user_id = uid));
end;
$$;

-- the writes from 026 also stop while Premium is off
create or replace function public.display_set_chore(p_token text, p_owner uuid, p_id uuid, p_value text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; n int;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  if p_value is null or char_length(p_value) > 500 then return jsonb_build_object('ok', false, 'error', 'bad_value'); end if;
  begin perform p_value::jsonb; exception when others then return jsonb_build_object('ok', false, 'error', 'bad_value'); end;
  update public.household_info set value = p_value, updated_at = now()
   where user_id = p_owner and id = p_id and category = 'chore' and deleted_at is null
     and (user_id = f.owner_id or (f.cid is not null and circle_id = f.cid));
  get diagnostics n = row_count;
  return case when n = 1 then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'error', 'not_found') end;
end;
$$;

create or replace function public.display_add_shopping(p_token text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80); new_id uuid := gen_random_uuid();
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  if nm = '' then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  insert into public.shopping_items (user_id, id, name, circle_id) values (f.owner_id, new_id, nm, f.cid);
  return jsonb_build_object('ok', true, 'id', new_id);
end;
$$;

create or replace function public.display_add_event(p_token text, p_title text, p_date date, p_time time default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; t text := left(btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')), 120); new_id uuid := gen_random_uuid();
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  if t = '' then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if p_date is null or p_date < current_date - 1 or p_date > current_date + 730 then return jsonb_build_object('ok', false, 'error', 'bad_date'); end if;
  insert into public.appointments (user_id, id, title, appt_date, appt_time) values (f.owner_id, new_id, t, p_date, p_time);
  return jsonb_build_object('ok', true, 'id', new_id);
end;
$$;

revoke all on function public.display_set_shopping(text, uuid, uuid, boolean), public.display_version(text) from public;
grant execute on function public.display_set_shopping(text, uuid, uuid, boolean), public.display_version(text) to anon, authenticated;
-- create or replace keeps the 026 grants on the replaced functions; restate the one that must never be anon
revoke all on function public.display_pair_approve(text, text) from public, anon;
grant execute on function public.display_pair_approve(text, text) to authenticated;
