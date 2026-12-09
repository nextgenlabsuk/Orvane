-- 030: Little Helpers — a weekly star chart for children (Household › Helpers).
-- One table, three kinds of row:
--   child   a child's profile: first name, emoji, colour, weekly goal, prize, pocket money settings, daily jobs.
--   star    one star given to a child on a day, with a short reason (or the job that earned it).
--   payout  pocket money handed over (Premium jar), so the app can show what's still owed.
-- Stars are never taken away for bad behaviour (Luke, 9 Dec). The app only deletes a star to undo a mis-tap.
-- Shared with a partner like the meal planner: once in a circle, rows carry circle_id and both of you can read and
-- update them; only the person who made a row can hard-delete it (the app soft-deletes with deleted_at).
-- No ages, surnames or photos are stored: a first name, an emoji and a colour are enough.

create table if not exists public.helpers (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           uuid not null,
  kind         text not null check (kind in ('child', 'star', 'payout')),
  name         text not null default '' check (char_length(name) <= 60),
  emoji        text not null default '' check (char_length(emoji) <= 8),
  colour       text not null default '' check (char_length(colour) <= 16),
  child_id     uuid,
  day          date,
  source       text not null default '' check (source in ('', 'job')),
  goal         integer check (goal is null or goal between 1 and 100),
  prize        text not null default '' check (char_length(prize) <= 60),
  money_pence  integer check (money_pence is null or money_pence between 0 and 100000),
  star_pence   integer check (star_pence is null or star_pence between 0 and 10000),
  jobs         jsonb not null default '[]'::jsonb check (jsonb_typeof(jobs) = 'array' and jsonb_array_length(jobs) <= 12 and pg_column_size(jobs) <= 2000),
  pence        integer check (pence is null or pence between 0 and 1000000),
  circle_id    uuid references public.circles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  synced_at    timestamptz not null default clock_timestamp(),
  deleted_at   timestamptz,
  primary key (user_id, id),
  check (kind <> 'child' or char_length(name) between 1 and 40),
  check (kind = 'child' or (child_id is not null and day is not null))
);
create index if not exists helpers_user_idx on public.helpers (user_id) where deleted_at is null;
create index if not exists helpers_user_synced_idx on public.helpers (user_id, synced_at);
create index if not exists helpers_circle_idx on public.helpers (circle_id) where circle_id is not null;

alter table public.helpers enable row level security;
drop policy if exists helpers_select on public.helpers;
drop policy if exists helpers_insert on public.helpers;
drop policy if exists helpers_update on public.helpers;
drop policy if exists helpers_delete on public.helpers;
create policy helpers_select on public.helpers for select to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())));
create policy helpers_insert on public.helpers for insert to authenticated
  with check (user_id = auth.uid() and (circle_id is null or circle_id = (select public.my_circle_id())));
create policy helpers_update on public.helpers for update to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())))
  with check (
    (user_id = auth.uid() and (circle_id is null or circle_id = (select public.my_circle_id())))
    or (circle_id is not null and circle_id = (select public.my_circle_id()))
  );
create policy helpers_delete on public.helpers for delete to authenticated using (user_id = auth.uid());

drop trigger if exists dm_touch on public.helpers;
create trigger dm_touch before insert or update on public.helpers
  for each row execute function public.dm_touch();

revoke all on public.helpers from anon;
revoke truncate, references, trigger on public.helpers from authenticated;
grant select, insert, update, delete on public.helpers to authenticated;
