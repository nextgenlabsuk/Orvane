-- Structured appointment details (Calendar AI extraction). All nullable, size-capped; old rows are untouched.
-- Own-row RLS on public.appointments already covers new columns. Postcode is read from `location`, not stored.
alter table public.appointments add column if not exists organisation text check (organisation is null or char_length(organisation) <= 80);
alter table public.appointments add column if not exists building     text check (building     is null or char_length(building)     <= 80);
alter table public.appointments add column if not exists phone        text check (phone        is null or char_length(phone)        <= 30);
alter table public.appointments add column if not exists parking      text check (parking      is null or char_length(parking)      <= 300);
