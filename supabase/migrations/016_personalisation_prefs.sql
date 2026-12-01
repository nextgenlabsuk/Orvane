-- Personalisation: theme, accent colour, background and Home dashboard layout.
-- One nullable jsonb column on the existing user_preferences row. It inherits that table's own-row RLS (select/update by owner),
-- so no new policies are needed. Null = "never customised" (the app then keeps the device's choice / the DAYMATE default).
alter table public.user_preferences
  add column if not exists personalisation jsonb
  check (personalisation is null or (jsonb_typeof(personalisation) = 'object' and pg_column_size(personalisation) <= 4096));
comment on column public.user_preferences.personalisation is 'Theme, accent colour, background and Home dashboard layout (small JSON object, written by the app only).';
