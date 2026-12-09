-- Hivora — Migration 030: Money on the kitchen display, behind a 4-digit PIN. NOT applied automatically: Luke types "Deploy" first.
--
-- Until now a kitchen display never saw Money (026). This adds one locked panel: Money in, Bills, Spending, Left and
-- Spare after budget for the current money month. Nothing else from Money: no bill names, no amounts per bill, no income names.
--
--   1. The person turns it on in the app (Settings › Paired displays › Money on the display) and picks a 4-digit PIN.
--      money_display_set_pin() keeps only a salted sha256 of it.
--   2. Their phone works the five figures out (the same sums as Money › Overview) and saves them with money_display_put()
--      whenever they change. The database never works money out itself.
--   3. On the display, the Money button asks for the PIN. display_money() (paired display) or money_display_get()
--      (signed in on that device) checks it here, on the server, and only then returns the figures.
--      5 wrong PINs in 15 minutes locks it for that display (or account) until the 15 minutes are up.
--   4. money_display_off() deletes the row: PIN and figures are gone, and the display's Money button disappears.
--
-- A display shows its owner's figures (the person who paired it). Partners each have their own PIN and figures.
-- Kitchen display is Premium (026), so display_money() checks is_premium() like display_data() does.
--
-- New tables (nobody reads them directly; only the functions below):
--   display_money           one row per person: pin_salt, pin_hash, figures (jsonb), updated_at
--   display_money_attempts  wrong PINs, for the guessing limit

create table if not exists public.display_money (
  owner_id   uuid primary key references auth.users (id) on delete cascade,
  pin_salt   text not null,
  pin_hash   bytea not null,
  figures    jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.display_money_attempts (
  who uuid not null,                       -- a display's id, or a person's id when signed in on the display
  at  timestamptz not null default now()
);
create index if not exists display_money_attempts_idx on public.display_money_attempts (who, at);
alter table public.display_money          enable row level security;
alter table public.display_money_attempts enable row level security;
revoke all on public.display_money, public.display_money_attempts from public, anon, authenticated;

-- helpers (not callable from the app)
create or replace function public.dm_money_pin_ok(p_pin text) returns boolean language sql immutable set search_path = '' as $$
  select p_pin is not null and p_pin ~ '^[0-9]{4}$'
$$;
create or replace function public.dm_money_hash(p_salt text, p_pin text) returns bytea language sql immutable set search_path = '' as $$
  select sha256(convert_to(p_salt || ':' || p_pin, 'utf8'))
$$;
-- Check a PIN for owner p_owner, counting wrong tries against p_who. Returns the reply for the display.
create or replace function public.dm_money_unlock(p_owner uuid, p_who uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.display_money; wrong int; wait_s int;
begin
  select * into m from public.display_money where owner_id = p_owner;
  if m.owner_id is null then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  if p_pin is null then return jsonb_build_object('ok', false, 'error', 'pin', 'enabled', true); end if;   -- "is it on?" (show the button)
  delete from public.display_money_attempts where at < now() - interval '1 day';
  select count(*), coalesce(extract(epoch from (min(at) + interval '15 minutes' - now()))::int, 0) into wrong, wait_s
    from public.display_money_attempts where who = p_who and at > now() - interval '15 minutes';
  if wrong >= 5 then return jsonb_build_object('ok', false, 'error', 'locked', 'wait', greatest(wait_s, 1)); end if;
  if not public.dm_money_pin_ok(p_pin) or public.dm_money_hash(m.pin_salt, p_pin) <> m.pin_hash then
    insert into public.display_money_attempts (who) values (p_who);
    return jsonb_build_object('ok', false, 'error', 'wrong', 'left', greatest(0, 4 - wrong));
  end if;
  delete from public.display_money_attempts where who = p_who;
  return jsonb_build_object('ok', true, 'figures', m.figures, 'updated_at', m.updated_at);
end;
$$;
revoke all on function public.dm_money_pin_ok(text), public.dm_money_hash(text, text), public.dm_money_unlock(uuid, uuid, text) from public, anon, authenticated;

-- App (signed in): turn on / change the PIN. Keeps the figures already saved.
create or replace function public.money_display_set_pin(p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); salt text := gen_random_uuid()::text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  if not public.dm_money_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;
  insert into public.display_money (owner_id, pin_salt, pin_hash) values (uid, salt, public.dm_money_hash(salt, p_pin))
    on conflict (owner_id) do update set pin_salt = excluded.pin_salt, pin_hash = excluded.pin_hash, updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

-- App: save the five figures (only when it's on). Small, numbers only, so nothing else can be parked here.
create or replace function public.money_display_put(p_figures jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); k text; f jsonb := '{}'::jsonb;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  if jsonb_typeof(p_figures) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad_figures'); end if;
  foreach k in array array['in', 'bills', 'spending', 'left', 'spare', 'toCome'] loop
    if p_figures ? k and jsonb_typeof(p_figures -> k) = 'number' and abs((p_figures ->> k)::numeric) <= 99999999 then f := f || jsonb_build_object(k, trunc((p_figures ->> k)::numeric)); end if;
  end loop;
  if p_figures ? 'from' and (p_figures ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$' then f := f || jsonb_build_object('from', p_figures ->> 'from'); end if;
  if p_figures ? 'to'   and (p_figures ->> 'to')   ~ '^\d{4}-\d{2}-\d{2}$' then f := f || jsonb_build_object('to', p_figures ->> 'to'); end if;
  update public.display_money set figures = f, updated_at = now() where owner_id = uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- App: is it on? (for Settings)
create or replace function public.money_display_status() returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'enabled', exists (select 1 from public.display_money where owner_id = auth.uid()),
    'updated_at', (select updated_at from public.display_money where owner_id = auth.uid()))
$$;

-- App: turn it off (PIN and figures deleted).
create or replace function public.money_display_off() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.display_money where owner_id = auth.uid();
  return jsonb_build_object('ok', true);
end;
$$;

-- Paired display: p_pin null = "is Money on?"; a PIN = unlock.
create or replace function public.display_money(p_token text, p_pin text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f record;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  return public.dm_money_unlock(f.owner_id, f.device_id, p_pin);
end;
$$;

-- Signed in on the display device: same, for your own figures.
create or replace function public.money_display_get(p_pin text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  return public.dm_money_unlock(auth.uid(), auth.uid(), p_pin);
end;
$$;

revoke all on function public.money_display_set_pin(text), public.money_display_put(jsonb), public.money_display_status(),
  public.money_display_off(), public.money_display_get(text), public.display_money(text, text) from public, anon, authenticated;
grant execute on function public.money_display_set_pin(text), public.money_display_put(jsonb), public.money_display_status(),
  public.money_display_off(), public.money_display_get(text) to authenticated;
grant execute on function public.display_money(text, text) to anon, authenticated;
