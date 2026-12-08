-- Hivora — Migration 023: "circles" stage 4 — pay (income) can be shared with a partner, one item at a time. NOT applied automatically.
-- Needs 020, 021 and 022 first.
--
-- What it changes
--   household_info policies   a row of kind "income" may now carry the circle id, so the other member can see and change it.
--                              Nothing is shared automatically: joining a circle never shares pay (only the person switching
--                              "Share with ..." on for that one item does it). Budgets and spending stay private forever.
--   circle_status             replaced: also reports "income_share": true, so the app only offers the switch once this is live.
--
-- Leaving a circle: pay goes back to being private to its owner (no copies are made); circle_leave already only copies notes, dates and chores.
-- The assistant and the notification jobs only read the signed-in person's own rows, so a partner's pay is never shown to the assistant.
-- Reverse with supabase/migrations/023_circles_income_ROLLBACK.sql.example

drop policy if exists household_info_select on public.household_info;
drop policy if exists household_info_insert on public.household_info;
drop policy if exists household_info_update on public.household_info;
create policy household_info_select on public.household_info for select to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income') or (category = 'amount' and public.dm_bill_shared(label, circle_id)))));
create policy household_info_insert on public.household_info for insert to authenticated
  with check (user_id = auth.uid() and (circle_id is null or (circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))));
create policy household_info_update on public.household_info for update to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income') or (category = 'amount' and public.dm_bill_shared(label, circle_id)))))
  with check (
    (user_id = auth.uid() and (circle_id is null or (circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))))
    or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))
  );

create or replace function public.circle_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare cid uuid := public.my_circle_id();
begin
  if auth.uid() is null or cid is null then return jsonb_build_object('circle_id', null, 'members', '[]'::jsonb, 'events_bills', true, 'income_share', true); end if;
  return jsonb_build_object(
    'circle_id', cid,
    'events_bills', true,
    'income_share', true,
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
