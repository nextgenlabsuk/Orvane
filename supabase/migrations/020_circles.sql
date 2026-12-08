-- Hivora — Migration 020: "circles" (share with a partner) — stage 1: the shopping list. NOT applied automatically.
--
-- What it adds
--   circles / circle_members   a circle is two people (cap enforced). A person can be in one circle at a time.
--   circle_invites             one-time invite codes, stored only as a SHA-256 hash, valid 24 hours.
--   circle_join_attempts       failed-code log used to limit guessing (5 per hour per person).
--   shopping_items.circle_id   nullable. When set, the other member of that circle can see and change the row.
--   RPCs                       circle_status, circle_create_invite, circle_join, circle_leave (the ONLY way to change circles).
--
-- What it does NOT touch: any other table or policy, Premium / entitlements, the AI functions, notifications, storage.
-- Everything is additive. Rows nobody has shared behave exactly as before (circle_id stays null).
-- Reverse with supabase/migrations/020_circles_ROLLBACK.sql.example
--
-- Rules (agreed defaults)
--   * Items stay with the person who created them (user_id never changes).
--   * When someone leaves, the circle is dissolved: each person keeps what they own, and the leaver also gets a COPY
--     of the other person's items. The other person keeps their own items.
--   * The assistant only ever reads the signed-in person's own rows, so the partner's items are never shown to it.

create table if not exists public.circles (
  id         uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.circle_members (
  circle_id uuid not null references public.circles (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id),
  unique (user_id)                                   -- one circle per person
);

create table if not exists public.circle_invites (
  code_hash  bytea primary key,                      -- sha256 of the code; the code itself is never stored
  circle_id  uuid not null references public.circles (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists public.circle_join_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists circle_join_attempts_idx on public.circle_join_attempts (user_id, at);

-- Hard cap: two people per circle (checked under a lock so two joins at once cannot both get in).
create or replace function public.dm_circle_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.circle_id::text));
  if (select count(*) from public.circle_members where circle_id = new.circle_id) >= 2 then
    raise exception 'circle_full';
  end if;
  return new;
end;
$$;
revoke all on function public.dm_circle_cap() from public, anon, authenticated;
drop trigger if exists dm_circle_cap on public.circle_members;
create trigger dm_circle_cap before insert on public.circle_members for each row execute function public.dm_circle_cap();

-- The circle the signed-in person is in (null when none). SECURITY DEFINER so policies can use it without recursion.
create or replace function public.my_circle_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select circle_id from public.circle_members where user_id = auth.uid() limit 1;
$$;
revoke all on function public.my_circle_id() from public, anon;
grant execute on function public.my_circle_id() to authenticated;

-- Row Level Security: read-only for people; every change goes through the RPCs below.
alter table public.circles              enable row level security;
alter table public.circle_members       enable row level security;
alter table public.circle_invites       enable row level security;
alter table public.circle_join_attempts enable row level security;

drop policy if exists circles_select on public.circles;
create policy circles_select on public.circles for select to authenticated using (id = (select public.my_circle_id()));
drop policy if exists circle_members_select on public.circle_members;
create policy circle_members_select on public.circle_members for select to authenticated using (circle_id = (select public.my_circle_id()));

revoke all on public.circles, public.circle_members, public.circle_invites, public.circle_join_attempts from anon;
revoke insert, update, delete on public.circles, public.circle_members from authenticated;
revoke all on public.circle_invites, public.circle_join_attempts from authenticated;

-- Shopping items can belong to a circle. Deleting the circle simply un-shares them (set null).
alter table public.shopping_items add column if not exists circle_id uuid references public.circles (id) on delete set null;
create index if not exists shopping_items_circle_idx on public.shopping_items (circle_id) where circle_id is not null;

-- The other member can read and change shared rows (tick, edit, remove). They can never take ownership, un-share someone
-- else's row, or move a row into a circle they are not in. Inserting stays "as yourself" only.
drop policy if exists shopping_items_select on public.shopping_items;
drop policy if exists shopping_items_insert on public.shopping_items;
drop policy if exists shopping_items_update on public.shopping_items;
create policy shopping_items_select on public.shopping_items for select to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())));
create policy shopping_items_insert on public.shopping_items for insert to authenticated
  with check (user_id = auth.uid() and (circle_id is null or circle_id = (select public.my_circle_id())));
create policy shopping_items_update on public.shopping_items for update to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())))
  with check (
    (user_id = auth.uid() and (circle_id is null or circle_id = (select public.my_circle_id())))
    or (circle_id is not null and circle_id = (select public.my_circle_id()))
  );
-- (shopping_items_delete is unchanged: own rows only. The app soft-deletes, which is an update.)

-- ---------------------------------------------------------------------------------------------------------------
-- RPCs. All return jsonb; expected problems come back as {ok:false,error:'...'} (not exceptions) so that a failed
-- code attempt is still recorded.
-- ---------------------------------------------------------------------------------------------------------------

-- Who is in my circle (names come from profiles; nothing else about the other person is exposed).
create or replace function public.circle_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare cid uuid := public.my_circle_id();
begin
  if auth.uid() is null or cid is null then return jsonb_build_object('circle_id', null, 'members', '[]'::jsonb); end if;
  return jsonb_build_object(
    'circle_id', cid,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', coalesce(nullif(p.display_name, ''), 'Your partner'), 'me', m.user_id = auth.uid()) order by m.joined_at)
      from public.circle_members m left join public.profiles p on p.id = m.user_id
      where m.circle_id = cid), '[]'::jsonb),
    'invite_expires_at', (select max(i.expires_at) from public.circle_invites i where i.circle_id = cid and i.expires_at > now())
  );
end;
$$;

-- Start sharing: makes my circle if I do not have one, and returns a fresh one-time code (valid 24 hours).
create or replace function public.circle_create_invite()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid(); cid uuid; code text; exp timestamptz := now() + interval '24 hours';
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  select circle_id into cid from public.circle_members where user_id = uid;
  if cid is null then
    insert into public.circles (created_by) values (uid) returning id into cid;
    insert into public.circle_members (circle_id, user_id) values (cid, uid);
  end if;
  perform pg_advisory_xact_lock(hashtext(cid::text));
  if (select count(*) from public.circle_members where circle_id = cid) >= 2 then
    return jsonb_build_object('ok', false, 'error', 'circle_full');
  end if;
  delete from public.circle_invites where circle_id = cid or expires_at < now();      -- one live code at a time
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.circle_invites (code_hash, circle_id, created_by, expires_at) values (sha256(convert_to(code, 'utf8')), cid, uid, exp);
  return jsonb_build_object('ok', true, 'code', code, 'expires_at', exp);
end;
$$;

-- Join with someone's code. Five wrong codes in an hour locks guessing for that person until the hour passes.
create or replace function public.circle_join(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid(); norm text; cid uuid;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  delete from public.circle_join_attempts where at < now() - interval '1 day';
  if (select count(*) from public.circle_join_attempts where user_id = uid and at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  if exists (select 1 from public.circle_members where user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'already_in_circle');
  end if;
  norm := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  select circle_id into cid from public.circle_invites where code_hash = sha256(convert_to(norm, 'utf8')) and expires_at > now();
  if cid is null then
    insert into public.circle_join_attempts (user_id) values (uid);
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  perform pg_advisory_xact_lock(hashtext(cid::text));
  if (select count(*) from public.circle_members where circle_id = cid) >= 2 then
    return jsonb_build_object('ok', false, 'error', 'circle_full');
  end if;
  insert into public.circle_members (circle_id, user_id) values (cid, uid);
  delete from public.circle_invites where circle_id = cid;
  -- Both people's current shopping lists become shared (the update stamps synced_at, so both devices pick it up).
  update public.shopping_items set circle_id = cid
   where deleted_at is null and circle_id is distinct from cid
     and user_id in (select user_id from public.circle_members where circle_id = cid);
  return jsonb_build_object('ok', true);
end;
$$;

-- Leave (or cancel an unused invite). The circle is dissolved; the leaver is given a copy of the other person's items.
create or replace function public.circle_leave()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid(); cid uuid;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  select circle_id into cid from public.circle_members where user_id = uid;
  if cid is null then return jsonb_build_object('ok', true); end if;
  perform pg_advisory_xact_lock(hashtext(cid::text));
  insert into public.shopping_items (user_id, id, list_name, name, category, quantity, checked, created_at, updated_at)
    select uid, gen_random_uuid(), s.list_name, s.name, s.category, s.quantity, s.checked, s.created_at, now()
      from public.shopping_items s where s.circle_id = cid and s.user_id <> uid and s.deleted_at is null;
  delete from public.circles where id = cid;           -- members + invites cascade; every item's circle_id becomes null
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.circle_status(), public.circle_create_invite(), public.circle_join(text), public.circle_leave() from public, anon;
grant execute on function public.circle_status(), public.circle_create_invite(), public.circle_join(text), public.circle_leave() to authenticated;
