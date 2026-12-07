-- Orvane — Migration 021: "circles" stage 2 — the Household section (chores, key dates, notes). NOT applied automatically.
-- Needs 020_circles.sql first.
--
-- What it adds / changes
--   household_info.circle_id   nullable. When set, the other member of that circle can see and change the row.
--                              ONLY chores, key dates and notes can ever be shared. The Money kinds that live in the same
--                              table (income, budget, spend, amount) can never be shared: the policies below refuse it.
--   household_info policies    select / insert / update widened exactly like shopping_items (020). Delete stays own-only.
--   circle_join, circle_leave  replaced so that they now handle BOTH the shopping list and the household items.
--
-- What it does NOT touch: any other table or policy, Premium / entitlements, the AI functions, notifications, storage.
-- Everything is additive; rows nobody has shared behave exactly as before (circle_id stays null).
-- Reverse with supabase/migrations/021_circles_household_ROLLBACK.sql.example
--
-- Rules (same as the shopping list; Money is never part of it)
--   * Items stay with the person who created them (user_id never changes).
--   * Joining shares both people's current items (shopping and household). Leaving dissolves the circle: each person keeps
--     what they own, and the leaver also gets a COPY of the other person's items.
--   * The assistant and the reminder jobs only ever read a person's own rows, so a partner's items are never shown to the
--     assistant, and chore / key-date reminders still go to the person who created them.

alter table public.household_info add column if not exists circle_id uuid references public.circles (id) on delete set null;
create index if not exists household_info_circle_idx on public.household_info (circle_id) where circle_id is not null;

drop policy if exists household_info_select on public.household_info;
drop policy if exists household_info_insert on public.household_info;
drop policy if exists household_info_update on public.household_info;
create policy household_info_select on public.household_info for select to authenticated
  using (user_id = auth.uid() or (circle_id is not null and category in ('note', 'date', 'chore') and circle_id = (select public.my_circle_id())));
create policy household_info_insert on public.household_info for insert to authenticated
  with check (user_id = auth.uid() and (circle_id is null or (category in ('note', 'date', 'chore') and circle_id = (select public.my_circle_id()))));
create policy household_info_update on public.household_info for update to authenticated
  using (user_id = auth.uid() or (circle_id is not null and category in ('note', 'date', 'chore') and circle_id = (select public.my_circle_id())))
  with check (
    (user_id = auth.uid() and (circle_id is null or (category in ('note', 'date', 'chore') and circle_id = (select public.my_circle_id()))))
    or (circle_id is not null and category in ('note', 'date', 'chore') and circle_id = (select public.my_circle_id()))
  );
-- (household_info_delete is unchanged: own rows only. The app soft-deletes, which is an update.)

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
  -- Both people's current shopping lists and household items become shared (the update stamps synced_at, so both devices pick it up).
  update public.shopping_items set circle_id = cid
   where deleted_at is null and circle_id is distinct from cid
     and user_id in (select user_id from public.circle_members where circle_id = cid);
  update public.household_info set circle_id = cid
   where deleted_at is null and circle_id is distinct from cid and category in ('note', 'date', 'chore')
     and user_id in (select user_id from public.circle_members where circle_id = cid);
  return jsonb_build_object('ok', true);
end;
$$;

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
  insert into public.household_info (user_id, id, label, value, category, created_at, updated_at)
    select uid, gen_random_uuid(), h.label, h.value, h.category, h.created_at, now()
      from public.household_info h where h.circle_id = cid and h.user_id <> uid and h.deleted_at is null and h.category in ('note', 'date', 'chore');
  delete from public.circles where id = cid;           -- members + invites cascade; every item's circle_id becomes null
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.circle_join(text), public.circle_leave() from public, anon;
grant execute on function public.circle_join(text), public.circle_leave() to authenticated;
