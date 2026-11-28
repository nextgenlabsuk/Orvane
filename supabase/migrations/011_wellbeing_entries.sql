-- Stage 7: Wellbeing foundation.
-- One user-owned table for mood, water, sleep, habits (and their definitions) and personal notes.
-- Same pattern as the other data tables: own-rows-only RLS, stale-write guard (dm_touch), soft delete, synced_at cursor.
-- Not read by the assistant edge function (it selects specific tables) and never used for notifications.
create table if not exists public.wellbeing_entries (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         uuid not null,
  day        date not null,
  kind       text not null check (kind in ('mood','water','sleep','habit','habit_def','note')),
  ref        text not null default '' check (char_length(ref) <= 40),
  value      integer not null default 0 check (value between 0 and 1440),
  text       text not null default '' check (char_length(text) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  synced_at  timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (user_id, id)
);
create index if not exists wellbeing_entries_user_day_idx on public.wellbeing_entries (user_id, day desc) where deleted_at is null;
create index if not exists wellbeing_entries_user_synced_idx on public.wellbeing_entries (user_id, synced_at);

alter table public.wellbeing_entries enable row level security;
drop policy if exists wellbeing_entries_select on public.wellbeing_entries;
drop policy if exists wellbeing_entries_insert on public.wellbeing_entries;
drop policy if exists wellbeing_entries_update on public.wellbeing_entries;
drop policy if exists wellbeing_entries_delete on public.wellbeing_entries;
create policy wellbeing_entries_select on public.wellbeing_entries for select to authenticated using (user_id = auth.uid());
create policy wellbeing_entries_insert on public.wellbeing_entries for insert to authenticated with check (user_id = auth.uid());
create policy wellbeing_entries_update on public.wellbeing_entries for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy wellbeing_entries_delete on public.wellbeing_entries for delete to authenticated using (user_id = auth.uid());

drop trigger if exists dm_touch on public.wellbeing_entries;
create trigger dm_touch before insert or update on public.wellbeing_entries
  for each row execute function public.dm_touch();

revoke all on public.wellbeing_entries from anon;
