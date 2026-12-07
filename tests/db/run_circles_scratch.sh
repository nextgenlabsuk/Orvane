#!/usr/bin/env bash
# Builds a throwaway database on a LOCAL Postgres (never Supabase), applies the migrations and runs circles_scratch.sql.
# Usage: PGHOST=/tmp/pgs PGPORT=5544 PGUSER=postgres tests/db/run_circles_scratch.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -q -v ON_ERROR_STOP=1 -X"
DB=circles_scratch
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
$P -d $DB -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end \$\$;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as \$f\$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid \$f\$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create extension if not exists pgcrypto;" >/dev/null 2>&1
$P -d $DB -f supabase/migrations/001_daymate_part2.sql >/dev/null 2>&1 || { echo 'migration 001 failed'; exit 1; }
# 006 ends with a one-off grant for real accounts that do not exist in a scratch database; everything before that point is what the test needs.
psql -q -X -d $DB -f supabase/migrations/006_premium.sql >/dev/null 2>&1 || true
for f in 010_shopping_category_quantity 018_revoke_unneeded_privileges 020_circles 021_circles_household 022_circles_events_bills 023_circles_income 024_circles_premium; do $P -d $DB -f supabase/migrations/$f.sql >/dev/null 2>&1 || { echo "migration $f failed"; exit 1; }; done
OUT=$($P -d $DB -f tests/db/circles_scratch.sql 2>&1) || { echo "$OUT" | grep -E "ERROR|FAIL" ; echo "DATABASE CHECKS FAILED"; exit 1; }
echo "$OUT" | grep -c "ok   -" | sed 's/^/checks passed: /'
echo "$OUT" | grep "ALL CIRCLE"
OUT2=$($P -d $DB -f tests/db/household_scratch.sql 2>&1) || { echo "$OUT2" | grep -E "ERROR|FAIL" ; echo "HOUSEHOLD DATABASE CHECKS FAILED"; exit 1; }
echo "$OUT2" | grep -c "ok   -" | sed 's/^/household checks passed: /'
echo "$OUT2" | grep "ALL HOUSEHOLD"
OUT3=$($P -d $DB -f tests/db/events_bills_scratch.sql 2>&1) || { echo "$OUT3" | grep -E "ERROR|FAIL" ; echo "EVENTS AND BILLS DATABASE CHECKS FAILED"; exit 1; }
echo "$OUT3" | grep -c "ok   -" | sed 's/^/events and bills checks passed: /'
echo "$OUT3" | grep "ALL EVENTS"
OUT4=$($P -d $DB -f tests/db/income_scratch.sql 2>&1) || { echo "$OUT4" | grep -E "ERROR|FAIL" ; echo "INCOME DATABASE CHECKS FAILED"; exit 1; }
echo "$OUT4" | grep -c "ok   -" | sed 's/^/income checks passed: /'
echo "$OUT4" | grep "ALL INCOME"
OUT5=$($P -d $DB -f tests/db/premium_scratch.sql 2>&1) || { echo "$OUT5" | grep -E "ERROR|FAIL" ; echo "PREMIUM DATABASE CHECKS FAILED"; exit 1; }
echo "$OUT5" | grep -c "ok   -" | sed 's/^/premium checks passed: /'
echo "$OUT5" | grep "ALL PREMIUM"
