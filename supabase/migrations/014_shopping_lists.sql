-- Saved shopping lists: reusable list templates (name + items with quantity and aisle).
-- One row per list; the items live in a small jsonb array (max 100). Same pattern as the other data tables:
-- own-rows-only RLS, stale-write guard (dm_touch), soft delete and a synced_at cursor.
-- Not read by the assistant or notification functions.
create table if not exists public.shopping_lists (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         uuid not null,
  name       text not null check (char_length(name) between 1 and 60),
  items      jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 100 and pg_column_size(items) <= 40000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  synced_at  timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (user_id, id)
);
create index if not exists shopping_lists_user_idx on public.shopping_lists (user_id) where deleted_at is null;
create index if not exists shopping_lists_user_synced_idx on public.shopping_lists (user_id, synced_at);

alter table public.shopping_lists enable row level security;
drop policy if exists shopping_lists_select on public.shopping_lists;
drop policy if exists shopping_lists_insert on public.shopping_lists;
drop policy if exists shopping_lists_update on public.shopping_lists;
drop policy if exists shopping_lists_delete on public.shopping_lists;
create policy shopping_lists_select on public.shopping_lists for select to authenticated using (user_id = auth.uid());
create policy shopping_lists_insert on public.shopping_lists for insert to authenticated with check (user_id = auth.uid());
create policy shopping_lists_update on public.shopping_lists for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy shopping_lists_delete on public.shopping_lists for delete to authenticated using (user_id = auth.uid());

drop trigger if exists dm_touch on public.shopping_lists;
create trigger dm_touch before insert or update on public.shopping_lists
  for each row execute function public.dm_touch();

revoke all on public.shopping_lists from anon;
