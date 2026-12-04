-- DAYMATE — Migration 018: take away table privileges the app never uses (idempotent, reversible).
--
-- Why: Supabase grants every new table's full privilege set to the signed-in role. The app only ever needs SELECT / INSERT /
-- UPDATE / DELETE (and Row Level Security limits those to the person's own rows). TRUNCATE is NOT limited by Row Level Security,
-- and REFERENCES / TRIGGER let a role attach to or add triggers on a table. None are reachable through the Supabase REST API today,
-- but a signed-in user should not hold them at all (least privilege / defence in depth).
--
-- What this does NOT change: any SELECT / INSERT / UPDATE / DELETE grant, any RLS policy, any function, the service_role
-- (Edge Functions, webhooks, scheduler) or table ownership. Triggers keep firing (that needs no privilege from the caller).
--
-- Reverse with: supabase/migrations/018_revoke_unneeded_privileges_ROLLBACK.sql.example
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('revoke truncate, references, trigger on table public.%I from anon, authenticated', t.relname);
  end loop;
end $$;

-- Tables created from now on should not get them either.
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from anon, authenticated;
