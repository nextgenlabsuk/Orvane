#!/usr/bin/env bash
# Builds a throwaway database on a LOCAL Postgres (never Supabase), applies every migration and runs admin_scratch.sql.
# Usage: PGHOST=/tmp/pgs PGPORT=5544 PGUSER=postgres tests/db/run_admin_scratch.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -q -v ON_ERROR_STOP=1 -X"
DB=admin_scratch
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
$P -d $DB -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end \$\$;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now(), last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as \$f\$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid \$f\$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create extension if not exists pgcrypto;" >/dev/null 2>&1
for f in supabase/migrations/0*.sql; do
  case "$f" in
    *006_premium.sql) psql -q -X -d $DB -f "$f" >/dev/null 2>&1 || true ;;           # ends with a grant for a real account
    *013_avatars_private_bucket.sql) ;;                                               # Supabase storage only
    *) $P -d $DB -f "$f" >/dev/null 2>&1 || { echo "migration $f failed"; exit 1; } ;;
  esac
done
OUT=$($P -d $DB -f tests/db/admin_scratch.sql 2>&1) || { echo "$OUT" | grep -E "ERROR|FAIL"; echo "ADMIN DATABASE CHECKS FAILED"; exit 1; }
echo "$OUT" | grep -c "ok   -" | sed 's/^/admin checks passed: /'
echo "$OUT" | grep "ALL ADMIN"
