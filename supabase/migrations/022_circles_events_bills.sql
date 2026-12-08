-- Hivora — Migration 022: "circles" stage 3 — calendar events (appointments) and bills (reminders). NOT applied automatically.
-- Needs 020_circles.sql and 021_circles_household.sql first.
--
-- What it adds / changes
--   appointments.circle_id, reminders.circle_id   nullable. When set, the other member of that circle can see and change the row.
--                              Unlike shopping and household, NOTHING is shared automatically: the person switches sharing on
--                              for one event or one bill at a time (circle_id stays null until they do).
--   appointments / reminders policies   select / insert / update widened exactly like shopping_items (020). Delete stays own-only.
--   household_info 'amount' rows        the amount of a bill follows its bill: it is visible to the circle only while that bill is
--                              shared (a trigger copies the bill's circle onto the amount row; the policies below check it).
--                              Income, budgets and spending can still never be shared.
--   circle_status              replaced: also reports "events_bills": true, so the app only offers the switch once this migration is live.
--
-- What it does NOT touch: Premium / entitlements, the AI functions, notification jobs (they only read the owner's own rows), storage.
-- Leaving a circle: the circle is dissolved and every shared event / bill goes back to being private to its owner (no copies are made).
-- Reverse with supabase/migrations/022_circles_events_bills_ROLLBACK.sql.example

alter table public.appointments add column if not exists circle_id uuid references public.circles (id) on delete set null;
alter table public.reminders    add column if not exists circle_id uuid references public.circles (id) on delete set null;
create index if not exists appointments_circle_idx on public.appointments (circle_id) where circle_id is not null;
create index if not exists reminders_circle_idx on public.reminders (circle_id) where circle_id is not null;

do $$
declare t text;
begin
  foreach t in array array['appointments', 'reminders']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for select to authenticated
      using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated
      with check (user_id = auth.uid() and (circle_id is null or circle_id = (select public.my_circle_id())))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated
      using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())))
      with check (
        (user_id = auth.uid() and (circle_id is null or circle_id = (select public.my_circle_id())))
        or (circle_id is not null and circle_id = (select public.my_circle_id()))
      )', t || '_update', t);
  end loop;
end $$;
-- (the delete policies are unchanged: own rows only. The app soft-deletes, which is an update.)

-- Is there a shared bill with this id in this circle? (security definer so the household policies can ask without recursion)
create or replace function public.dm_bill_shared(p_bill text, p_circle uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_circle is not null and exists (
    select 1 from public.reminders r
     where r.id::text = p_bill and r.category = 'bill' and r.circle_id = p_circle and r.deleted_at is null);
$$;

-- household_info: chores, key dates and notes as before, plus bill amounts of shared bills. Money kinds stay private.
drop policy if exists household_info_select on public.household_info;
drop policy if exists household_info_insert on public.household_info;
drop policy if exists household_info_update on public.household_info;
create policy household_info_select on public.household_info for select to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore') or (category = 'amount' and public.dm_bill_shared(label, circle_id)))));
create policy household_info_insert on public.household_info for insert to authenticated
  with check (user_id = auth.uid() and (circle_id is null or (circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))));
create policy household_info_update on public.household_info for update to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore') or (category = 'amount' and public.dm_bill_shared(label, circle_id)))))
  with check (
    (user_id = auth.uid() and (circle_id is null or (circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))))
    or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))
  );

-- An amount row always carries the circle of its bill (or none). The app never has to say it.
create or replace function public.dm_amount_follow_bill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.category = 'amount' then
    new.circle_id := (select r.circle_id from public.reminders r
                       where r.id::text = new.label and r.category = 'bill' and r.deleted_at is null
                         and r.circle_id is not null and r.circle_id = public.my_circle_id() limit 1);
  end if;
  return new;
end;
$$;
drop trigger if exists dm_amount_follow_bill on public.household_info;
create trigger dm_amount_follow_bill before insert or update of category, label, circle_id on public.household_info
  for each row execute function public.dm_amount_follow_bill();

-- When a bill is shared or un-shared (or deleted), the amount rows for it follow.
create or replace function public.dm_bill_amounts_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare cid uuid := case when new.deleted_at is null and new.category = 'bill' then new.circle_id else null end;
begin
  if tg_op = 'UPDATE' and old.circle_id is not distinct from cid and (old.deleted_at is null) = (new.deleted_at is null) then return new; end if;
  update public.household_info h set circle_id = cid
   where h.category = 'amount' and h.label = new.id::text and h.circle_id is distinct from cid
     and (cid is null or h.user_id in (select m.user_id from public.circle_members m where m.circle_id = cid));
  return new;
end;
$$;
drop trigger if exists dm_bill_amounts_follow on public.reminders;
create trigger dm_bill_amounts_follow after insert or update of circle_id, deleted_at on public.reminders
  for each row when (new.category = 'bill') execute function public.dm_bill_amounts_follow();

create or replace function public.circle_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare cid uuid := public.my_circle_id();
begin
  if auth.uid() is null or cid is null then return jsonb_build_object('circle_id', null, 'members', '[]'::jsonb, 'events_bills', true); end if;
  return jsonb_build_object(
    'circle_id', cid,
    'events_bills', true,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', coalesce(nullif(p.display_name, ''), 'Your partner'), 'me', m.user_id = auth.uid()) order by m.joined_at)
      from public.circle_members m left join public.profiles p on p.id = m.user_id
      where m.circle_id = cid), '[]'::jsonb),
    'invite_expires_at', (select max(i.expires_at) from public.circle_invites i where i.circle_id = cid and i.expires_at > now())
  );
end;
$$;

revoke all on function public.dm_bill_shared(text, uuid), public.dm_amount_follow_bill(), public.dm_bill_amounts_follow(), public.circle_status() from public, anon;
grant execute on function public.dm_bill_shared(text, uuid), public.circle_status() to authenticated;

-- The two trigger functions are only ever run by their triggers; nobody signed in needs to be able to call them.
revoke execute on function public.dm_amount_follow_bill(), public.dm_bill_amounts_follow() from authenticated;
