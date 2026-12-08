-- Hivora — Migration 026: Kitchen Display pairing (Stage 5). NOT applied automatically: Luke types "Deploy" first.
--
-- A kitchen display (tablet, laptop, TV) never signs in. Instead:
--   1. The display makes a long random secret and keeps it on the device. Only its sha256 is sent here.
--   2. display_pair_start() gives the display a 6-digit code (valid 10 minutes) to show with a QR code.
--   3. The person types or scans the code on their phone, signed in: display_pair_approve() links that secret to their account.
--   4. From then on the display calls the display_* functions with its secret. They return only what the kitchen screen needs
--      (chores, upcoming events and non-bill reminders, the shopping list, home location) and allow only:
--      ticking a chore, adding a shopping item, adding a calendar event. No Money, no settings, no account, no notes.
--   5. Removing the display in Settings › Paired displays deletes the row: the secret stops working at once.
--
-- New tables
--   display_devices    one row per paired display. owner_id = who approved it. token_hash = sha256 of the display's secret.
--                      Owners can see, rename, set night hours and remove their own displays (never read the hash).
--   display_pairings   short-lived codes waiting to be approved. No one can read this table directly.
--   display_pair_attempts   wrong-code tries, for the guessing limit (10 an hour per person).
--
-- What a display sees is the same as its owner would in the app for these items: their own rows, plus rows shared
-- in their circle (shared chores, the shared shopping list, events/reminders switched to Share). Bills are never sent.
-- Things added on the display belong to the owner; a shopping item joins the shared list if they share one,
-- a calendar event is private to the owner (as it is when added in the app).

-- --------------------------------------------------------------------------
-- tables
-- --------------------------------------------------------------------------
create table if not exists public.display_devices (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users (id) on delete cascade,
  token_hash   bytea not null unique,
  name         text not null default 'Kitchen display' check (char_length(name) between 1 and 40),
  night_start  smallint not null default 1320 check (night_start between 0 and 1439),   -- minutes after midnight (22:00)
  night_end    smallint not null default 360  check (night_end between 0 and 1439),     -- 06:00
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz
);
create index if not exists display_devices_owner_idx on public.display_devices (owner_id);

create table if not exists public.display_pairings (
  code        text primary key check (code ~ '^[0-9]{6}$'),
  token_hash  bytea not null unique,
  expires_at  timestamptz not null
);

create table if not exists public.display_pair_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists display_pair_attempts_idx on public.display_pair_attempts (user_id, at);

alter table public.display_devices       enable row level security;
alter table public.display_pairings      enable row level security;
alter table public.display_pair_attempts enable row level security;

revoke all on public.display_devices, public.display_pairings, public.display_pair_attempts from anon, authenticated;
-- Owners: read their displays (not the hash), rename / set night hours, remove. Adding only happens through display_pair_approve.
grant select (id, owner_id, name, night_start, night_end, created_at, last_seen_at) on public.display_devices to authenticated;
grant update (name, night_start, night_end) on public.display_devices to authenticated;
grant delete on public.display_devices to authenticated;
drop policy if exists display_devices_select on public.display_devices;
drop policy if exists display_devices_update on public.display_devices;
drop policy if exists display_devices_delete on public.display_devices;
create policy display_devices_select on public.display_devices for select to authenticated using (owner_id = auth.uid());
create policy display_devices_update on public.display_devices for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy display_devices_delete on public.display_devices for delete to authenticated using (owner_id = auth.uid());

-- --------------------------------------------------------------------------
-- helpers (not callable from the app)
-- --------------------------------------------------------------------------
create or replace function public.dm_display_hash(p_token text)
returns bytea language sql immutable set search_path = '' as $$
  select case when p_token ~ '^[A-Za-z0-9_-]{32,128}$' then sha256(convert_to(p_token, 'utf8')) end
$$;

-- The display for a secret (and its owner's circle right now), or nothing. Marks it seen at most once a minute.
create or replace function public.dm_display_for(p_token text, out device_id uuid, out owner_id uuid, out cid uuid)
language plpgsql security definer set search_path = '' as $$
declare seen timestamptz;
begin
  select d.id, d.owner_id, d.last_seen_at into device_id, owner_id, seen from public.display_devices d where d.token_hash = public.dm_display_hash(p_token);
  if device_id is null then return; end if;
  if seen is null or seen < now() - interval '1 minute' then
    update public.display_devices set last_seen_at = now() where id = device_id;
  end if;
  select m.circle_id into cid from public.circle_members m where m.user_id = owner_id limit 1;
end;
$$;
revoke all on function public.dm_display_hash(text), public.dm_display_for(text) from public, anon, authenticated;

-- --------------------------------------------------------------------------
-- pairing
-- --------------------------------------------------------------------------
-- Display: get a code to show. Calling again with the same secret replaces its old code.
create or replace function public.display_pair_start(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h bytea := public.dm_display_hash(p_token); c text; exp timestamptz := now() + interval '10 minutes'; tries int := 0;
begin
  if h is null then return jsonb_build_object('ok', false, 'error', 'bad_token'); end if;
  if exists (select 1 from public.display_devices where token_hash = h) then return jsonb_build_object('ok', true, 'paired', true); end if;
  delete from public.display_pairings where expires_at < now() or token_hash = h;
  if (select count(*) from public.display_pairings) >= 1000 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  loop
    tries := tries + 1;
    c := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
    begin
      insert into public.display_pairings (code, token_hash, expires_at) values (c, h, exp);
      exit;
    exception when unique_violation then
      if tries >= 5 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
    end;
  end loop;
  return jsonb_build_object('ok', true, 'paired', false, 'code', c, 'expires_at', exp);
end;
$$;

-- Display: has my code been approved yet?
create or replace function public.display_pair_status(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h bytea := public.dm_display_hash(p_token);
begin
  if h is null then return jsonb_build_object('ok', false, 'error', 'bad_token'); end if;
  if exists (select 1 from public.display_devices where token_hash = h) then return jsonb_build_object('ok', true, 'state', 'paired'); end if;
  if exists (select 1 from public.display_pairings where token_hash = h and expires_at > now()) then return jsonb_build_object('ok', true, 'state', 'waiting'); end if;
  return jsonb_build_object('ok', true, 'state', 'expired');
end;
$$;

-- Phone (signed in): approve the code shown on a display. 10 wrong codes an hour, at most 5 displays per person.
create or replace function public.display_pair_approve(p_code text, p_name text default 'Kitchen display')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); norm text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g'); h bytea;
        nm text := left(btrim(coalesce(p_name, '')), 40); new_id uuid;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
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

-- --------------------------------------------------------------------------
-- what a paired display can read and do
-- --------------------------------------------------------------------------
create or replace function public.display_data(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; d public.display_devices; cid uuid; uid uuid;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  select * into d from public.display_devices where id = f.device_id;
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

-- Tick or untick a chore the display can see. Only its value (done / due / last done) changes.
create or replace function public.display_set_chore(p_token text, p_owner uuid, p_id uuid, p_value text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; n int;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if p_value is null or char_length(p_value) > 500 then return jsonb_build_object('ok', false, 'error', 'bad_value'); end if;
  begin perform p_value::jsonb; exception when others then return jsonb_build_object('ok', false, 'error', 'bad_value'); end;
  update public.household_info set value = p_value, updated_at = now()
   where user_id = p_owner and id = p_id and category = 'chore' and deleted_at is null
     and (user_id = f.owner_id or (f.cid is not null and circle_id = f.cid));
  get diagnostics n = row_count;
  return case when n = 1 then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'error', 'not_found') end;
end;
$$;

-- Add to the shopping list (the shared one, if the owner shares a list).
create or replace function public.display_add_shopping(p_token text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80); new_id uuid := gen_random_uuid();
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if nm = '' then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  insert into public.shopping_items (user_id, id, name, circle_id) values (f.owner_id, new_id, nm, f.cid);
  return jsonb_build_object('ok', true, 'id', new_id);
end;
$$;

-- Add a calendar event for the owner (private to them, like adding one in the app). Time is optional (all day).
create or replace function public.display_add_event(p_token text, p_title text, p_date date, p_time time default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; t text := left(btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')), 120); new_id uuid := gen_random_uuid();
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if t = '' then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if p_date is null or p_date < current_date - 1 or p_date > current_date + 730 then return jsonb_build_object('ok', false, 'error', 'bad_date'); end if;
  insert into public.appointments (user_id, id, title, appt_date, appt_time) values (f.owner_id, new_id, t, p_date, p_time);
  return jsonb_build_object('ok', true, 'id', new_id);
end;
$$;

revoke all on function public.display_pair_start(text), public.display_pair_status(text), public.display_data(text),
  public.display_set_chore(text, uuid, uuid, text), public.display_add_shopping(text, text), public.display_add_event(text, text, date, time),
  public.display_pair_approve(text, text) from public;
revoke all on function public.display_pair_approve(text, text) from anon;   -- Supabase grants new functions to anon by default
grant execute on function public.display_pair_start(text), public.display_pair_status(text), public.display_data(text),
  public.display_set_chore(text, uuid, uuid, text), public.display_add_shopping(text, text), public.display_add_event(text, text, date, time) to anon, authenticated;
grant execute on function public.display_pair_approve(text, text) to authenticated;
