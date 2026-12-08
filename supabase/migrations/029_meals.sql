-- Hivora — Migration 029: meal planner. NOT applied automatically: Luke types "Deploy" first.
--
-- One table, two kinds of row:
--   kind 'plan'    a meal on a day: day + slot (breakfast | lunch | dinner) + title (+ note, + recipe_id of the saved meal it came from)
--   kind 'recipe'  a saved meal ("Your meals"): title + ingredients (+ note), reused with one tap next time
-- Same pattern as the other data tables: stale-write guard (dm_touch), soft delete, synced_at cursor.
-- Shared like the shopping list: when someone is in a circle their meals carry its circle_id, and the other member can see,
-- change and remove them (never take them over or move them to another circle). Leaving a circle: each keeps their own.
-- The kitchen display gets today's and tomorrow's planned meals (display_data) and notices changes (display_version).
-- Reverse with supabase/migrations/029_meals_ROLLBACK.sql.example.

create table if not exists public.meals (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id          uuid not null,
  kind        text not null check (kind in ('plan', 'recipe')),
  title       text not null check (char_length(title) between 1 and 80),
  day         date,
  slot        text check (slot is null or slot in ('breakfast', 'lunch', 'dinner')),
  note        text not null default '' check (char_length(note) <= 200),
  ingredients jsonb not null default '[]'::jsonb check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 30 and pg_column_size(ingredients) <= 4000),
  recipe_id   uuid,
  circle_id   uuid references public.circles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz,
  primary key (user_id, id),
  check (kind <> 'plan' or (day is not null and slot is not null))
);
create index if not exists meals_user_idx on public.meals (user_id) where deleted_at is null;
create index if not exists meals_user_synced_idx on public.meals (user_id, synced_at);
create index if not exists meals_circle_idx on public.meals (circle_id) where circle_id is not null;
create index if not exists meals_day_idx on public.meals (day) where kind = 'plan' and deleted_at is null;

alter table public.meals enable row level security;
drop policy if exists meals_select on public.meals;
drop policy if exists meals_insert on public.meals;
drop policy if exists meals_update on public.meals;
drop policy if exists meals_delete on public.meals;
create policy meals_select on public.meals for select to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())));
create policy meals_insert on public.meals for insert to authenticated
  with check (user_id = auth.uid() and (circle_id is null or circle_id = (select public.my_circle_id())));
create policy meals_update on public.meals for update to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())))
  with check (
    (user_id = auth.uid() and (circle_id is null or circle_id = (select public.my_circle_id())))
    or (circle_id is not null and circle_id = (select public.my_circle_id()))
  );
create policy meals_delete on public.meals for delete to authenticated using (user_id = auth.uid());

drop trigger if exists dm_touch on public.meals;
create trigger dm_touch before insert or update on public.meals
  for each row execute function public.dm_touch();

revoke all on public.meals from anon;
revoke truncate, references, trigger on public.meals from authenticated;

-- --------------------------------------------------------------------------
-- the kitchen display: today's and tomorrow's meals (as of the database's date; the display picks out today/tomorrow itself)
-- --------------------------------------------------------------------------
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
    'meals', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'id', m.id, 'kind', m.kind, 'title', m.title, 'day', m.day, 'slot', m.slot,
                 'note', m.note, 'circle_id', m.circle_id, 'created_at', m.created_at, 'updated_at', m.updated_at))
               from public.meals m
              where m.deleted_at is null and m.kind = 'plan' and m.day between current_date - 1 and current_date + 2
                and (m.user_id = uid or (cid is not null and m.circle_id = cid))), '[]'::jsonb),
    'home', (select jsonb_build_object('name', p.home_name, 'lat', p.home_lat, 'lon', p.home_lon) from public.user_preferences p where p.user_id = uid));
end;
$$;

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
      coalesce(f.cid::text, '-'), d.name, d.night_start, d.night_end, current_date)
    into v;
  return jsonb_build_object('ok', true, 'v', md5(v));
end;
$$;
