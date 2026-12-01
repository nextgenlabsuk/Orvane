-- Wellbeing routines: personal daily/weekly routines with ordered steps and a short completion history.
-- One row per routine; steps and the per-day completion log live in small jsonb columns (log is trimmed to ~90 days by the app).
-- Same pattern as the other data tables: own-rows-only RLS, stale-write guard (dm_touch), soft delete, synced_at cursor.
-- Contains no health measurements, only the person's own routine names and step wording.
create table if not exists public.routines (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id          uuid not null,
  name        text not null check (char_length(name) between 1 and 40),
  repeat      text not null default 'daily' check (repeat in ('daily','weekly')),
  days        jsonb not null default '[]'::jsonb check (jsonb_typeof(days) = 'array' and jsonb_array_length(days) <= 7),
  remind_time text check (remind_time is null or remind_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  steps       jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 12 and pg_column_size(steps) <= 4000),
  log         jsonb not null default '{}'::jsonb check (jsonb_typeof(log) = 'object' and pg_column_size(log) <= 30000),
  paused      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz,
  primary key (user_id, id)
);
create index if not exists routines_user_idx on public.routines (user_id) where deleted_at is null;
create index if not exists routines_user_synced_idx on public.routines (user_id, synced_at);

alter table public.routines enable row level security;
drop policy if exists routines_select on public.routines;
drop policy if exists routines_insert on public.routines;
drop policy if exists routines_update on public.routines;
drop policy if exists routines_delete on public.routines;
create policy routines_select on public.routines for select to authenticated using (user_id = auth.uid());
create policy routines_insert on public.routines for insert to authenticated with check (user_id = auth.uid());
create policy routines_update on public.routines for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy routines_delete on public.routines for delete to authenticated using (user_id = auth.uid());

drop trigger if exists dm_touch on public.routines;
create trigger dm_touch before insert or update on public.routines
  for each row execute function public.dm_touch();

revoke all on public.routines from anon;
