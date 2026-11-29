-- Stage 8 database tests: evening summary, key-date reminders, chore reminders.
-- Safe to run on the live project: everything happens inside one DO block that ends by raising an exception,
-- which rolls the whole thing back (no data is kept). The exception message is the report: {"passed":N,"failed":[...]}.
do $test$
declare
  A constant uuid := 'aaaaaaaa-0000-4000-8000-00000000a001';
  F constant uuid := 'bbbbbbbb-0000-4000-8000-00000000b002';   -- free user
  N constant uuid := 'cccccccc-0000-4000-8000-00000000c003';   -- New York user
  passed int := 0; failed jsonb := '[]'::jsonb;
  c int; s text; k text;
  ld int;
begin
  create temp table r(name text, ok boolean, detail text) on commit drop;

  insert into auth.users (id, email) values (A, 'a@t.test'), (F, 'f@t.test'), (N, 'n@t.test');
  update public.entitlements set plan = 'premium', source = 'manual' where user_id in (A, N);
  update public.profiles set timezone = 'America/New_York' where id = N;
  update public.notification_preferences set push_enabled = true, evening_summary_enabled = true, default_time = '09:00' where user_id in (A, F, N);

  -- a free user can never keep the evening summary on
  insert into r select 'free user: evening summary forced off', not evening_summary_enabled, '' from public.notification_preferences where user_id = F;
  insert into r select 'premium user keeps evening summary on', evening_summary_enabled, '' from public.notification_preferences where user_id = A;
  insert into r select 'defaults: evening 19:00, dates on, chores on', evening_summary_time = '19:00' and dates_enabled and chores_enabled, '' from public.notification_preferences where user_id = F;

  -- ===== evening summary =====
  insert into public.tasks (user_id, id, title, priority, due_date, completed) values
    (A, gen_random_uuid(), 'Overdue task', 'low', '2026-11-20', false),
    (A, gen_random_uuid(), 'Today task',   'low', '2026-11-23', false),
    (A, gen_random_uuid(), 'Done task',    'low', '2026-11-23', true),
    (A, gen_random_uuid(), 'Future task',  'low', '2026-11-30', false);
  insert into public.reminders (user_id, id, title, category, remind_date, done) values
    (A, gen_random_uuid(), 'Ring dentist', 'general', '2026-11-23', false),
    (A, gen_random_uuid(), 'Energy bill',  'bill',    '2026-11-23', false),
    (A, gen_random_uuid(), 'Old bill',     'bill',    '2026-11-22', false);
  insert into public.tasks (user_id, id, title, priority, due_date, completed) values (F, gen_random_uuid(), 'Free task', 'low', '2026-11-23', false);

  select count(*) into c from public.evening_summary_candidates('2026-11-23T18:59:00Z') where user_id = A;
  insert into r values ('evening: nothing before 19:00', c = 0, c::text);
  select count(*), min(body), min(day_key) into c, s, k from public.evening_summary_candidates('2026-11-23T19:00:00Z') where user_id = A;
  insert into r values ('evening: fires at 19:00', c = 1, c::text);
  insert into r values ('evening: body counts overdue + today tasks, today reminders and bills', s = '2 tasks, 1 reminder, 1 bill still to do today', s);
  insert into r values ('evening: key is evening:<local date>', k = 'evening:2026-11-23', k);
  select count(*) into c from public.evening_summary_candidates('2026-11-23T20:59:00Z') where user_id = A;
  insert into r values ('evening: still inside the 2 h window at 20:59', c = 1, c::text);
  select count(*) into c from public.evening_summary_candidates('2026-11-23T21:00:00Z') where user_id = A;
  insert into r values ('evening: closed after 2 h', c = 0, c::text);
  select count(*) into c from public.evening_summary_candidates('2026-11-23T19:30:00Z') where user_id = F;
  insert into r values ('evening: free user never gets it', c = 0, c::text);
  -- same call twice gives the same key (the unique index then drops the second)
  select count(distinct day_key) into c from (select * from public.evening_summary_candidates('2026-11-23T19:05:00Z') union all select * from public.evening_summary_candidates('2026-11-23T19:55:00Z')) x where user_id = A;
  insert into r values ('evening: repeated runs produce one key', c = 1, c::text);
  -- BST: 19:00 local on 1 July is 18:00 UTC
  insert into public.tasks (user_id, id, title, priority, due_date, completed) values (A, gen_random_uuid(), 'Summer task', 'low', '2026-07-01', false);
  select count(*) into c from public.evening_summary_candidates('2026-07-01T17:59:00Z') where user_id = A;
  insert into r values ('evening: BST not yet at 17:59Z', c = 0, c::text);
  select count(*) into c from public.evening_summary_candidates('2026-07-01T18:00:00Z') where user_id = A;
  insert into r values ('evening: BST fires at 18:00Z', c = 1, c::text);
  -- time zone: New York, 19:00 EST = 00:00Z
  insert into public.tasks (user_id, id, title, priority, due_date, completed) values (N, gen_random_uuid(), 'NY task', 'low', '2026-11-23', false);
  select count(*), min(day_key) into c, k from public.evening_summary_candidates('2026-11-24T00:00:00Z') where user_id = N;
  insert into r values ('evening: New York user at 19:00 local', c = 1 and k = 'evening:2026-11-23', coalesce(k, '') || c);
  -- late evening time crossing midnight (23:30 + 2 h window) still reports the right day
  update public.notification_preferences set evening_summary_time = '23:30' where user_id = A;
  select count(*), min(day_key) into c, k from public.evening_summary_candidates('2026-11-24T00:10:00Z') where user_id = A;
  insert into r values ('evening: 23:30 setting still fires at 00:10 and keeps yesterday''s key', c = 1 and k = 'evening:2026-11-23', coalesce(k, '') || c);
  update public.notification_preferences set evening_summary_time = '19:00' where user_id = A;
  -- switches
  update public.notification_preferences set evening_summary_enabled = false where user_id = A;
  select count(*) into c from public.evening_summary_candidates('2026-11-23T19:00:00Z') where user_id = A;
  insert into r values ('evening: off when the switch is off', c = 0, c::text);
  update public.notification_preferences set evening_summary_enabled = true, push_enabled = false where user_id = A;
  select count(*) into c from public.evening_summary_candidates('2026-11-23T19:00:00Z') where user_id = A;
  insert into r values ('evening: off when phone notifications are off', c = 0, c::text);
  update public.notification_preferences set push_enabled = true where user_id = A;
  -- all done = silence
  update public.tasks set completed = true where user_id = A; update public.reminders set done = true where user_id = A;
  select count(*) into c from public.evening_summary_candidates('2026-11-23T19:00:00Z') where user_id = A;
  insert into r values ('evening: nothing unfinished means no notification', c = 0, c::text);
  update public.tasks set completed = false where user_id = A and title = 'Today task';
  update public.tasks set deleted_at = now() where user_id = A and title = 'Today task';
  select count(*) into c from public.evening_summary_candidates('2026-11-23T19:00:00Z') where user_id = A;
  insert into r values ('evening: deleted tasks are ignored', c = 0, c::text);

  -- ===== key dates =====
  update public.notification_preferences set push_enabled = true, dates_enabled = true, chores_enabled = true, default_time = '09:00' where user_id in (A, F);
  insert into public.household_info (user_id, id, label, value, category) values
    (A, '00000000-0000-4000-8000-000000000001', 'Anniversary',  '{"d":"2020-12-05","r":"yearly","t":"Book table"}', 'date'),
    (A, '00000000-0000-4000-8000-000000000002', 'Rent due',     '{"d":"2026-01-31","r":"monthly","t":""}', 'date'),
    (A, '00000000-0000-4000-8000-000000000003', 'Leap birthday','{"d":"2024-02-29","r":"yearly","t":""}', 'date'),
    (A, '00000000-0000-4000-8000-000000000004', 'One-off',      '{"d":"2026-12-20","r":"","t":""}', 'date'),
    (A, '00000000-0000-4000-8000-000000000005', 'Starts later', '{"d":"2027-06-01","r":"yearly","t":""}', 'date'),
    (A, '00000000-0000-4000-8000-000000000006', 'Bad json',     '{not json', 'date'),
    (A, '00000000-0000-4000-8000-000000000007', 'Bad date',     '{"d":"2026-02-30","r":"","t":""}', 'date'),
    (A, '00000000-0000-4000-8000-000000000008', 'Array value',  '[1,2]', 'date'),
    (A, '00000000-0000-4000-8000-000000000009', 'Plain note',   'just text', 'note');

  select count(*), min(body), min(occ_date), min(lead) into c, s, k, ld from public.key_date_candidates('2026-11-28T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: 7 days before at 09:00', c = 1 and s = 'In 7 days · Book table' and k = '2026-12-05' and ld = 7, coalesce(s, '') || c);
  select count(*) into c from public.key_date_candidates('2026-11-28T08:59:00Z') where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: not before the default time', c = 0, c::text);
  select count(*) into c from public.key_date_candidates('2026-11-28T10:59:00Z') where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: still inside catch-up window', c = 1, c::text);
  select count(*) into c from public.key_date_candidates('2026-11-28T11:01:00Z') where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: not after the catch-up window', c = 0, c::text);
  select count(*), min(body), min(lead) into c, s, ld from public.key_date_candidates('2026-12-05T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: on the day says Today (lead 0)', c = 1 and s = 'Today · Book table' and ld = 0, coalesce(s, ''));
  select count(*) into c from public.key_date_candidates('2026-12-02T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: nothing on other days', c = 0, c::text);
  select count(*) into c from public.key_date_candidates('2027-12-05T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: yearly repeat fires next year', c = 1, c::text);
  select count(distinct (source_id, lead, occ_date)) into c from (select * from public.key_date_candidates('2026-12-05T09:30:00Z') union all select * from public.key_date_candidates('2026-12-05T10:30:00Z')) x where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: repeated runs identify the same notification', c = 1, c::text);
  -- month-end clamping
  select count(*) into c from public.key_date_candidates('2026-02-28T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000002' and lead = 0;
  insert into r values ('date: monthly 31st lands on 28 Feb', c = 1, c::text);
  select count(*) into c from public.key_date_candidates('2026-02-27T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000002' and lead = 0;
  insert into r values ('date: monthly 31st not on 27 Feb', c = 0, c::text);
  select count(*) into c from public.key_date_candidates('2026-04-30T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000002' and lead = 0;
  insert into r values ('date: monthly 31st lands on 30 Apr', c = 1, c::text);
  select count(*) into c from public.key_date_candidates('2027-02-28T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000003' and lead = 0;
  insert into r values ('date: 29 Feb birthday on 28 Feb in a normal year', c = 1, c::text);
  select count(*) into c from public.key_date_candidates('2028-02-29T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000003' and lead = 0;
  insert into r values ('date: 29 Feb birthday on 29 Feb in a leap year', c = 1, c::text);
  select count(*) into c from public.key_date_candidates('2028-02-28T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000003' and lead = 0;
  insert into r values ('date: ...but not on 28 Feb in a leap year', c = 0, c::text);
  select count(*) into c from public.key_date_candidates('2026-12-13T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000004' and lead = 7;
  insert into r values ('date: one-off gets its 7-day reminder', c = 1, c::text);
  select count(*) into c from public.key_date_candidates('2027-12-13T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000004';
  insert into r values ('date: one-off never repeats', c = 0, c::text);
  select count(*) into c from public.key_date_candidates('2026-06-01T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000005';
  insert into r values ('date: repeating date does not fire before its start', c = 0, c::text);
  select count(*) into c from public.key_date_candidates('2026-11-28T09:00:00Z') where source_id in ('00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000008','00000000-0000-4000-8000-000000000009');
  insert into r values ('date: malformed values and notes are ignored without errors', c = 0, c::text);
  -- default time and zone
  update public.notification_preferences set default_time = '23:30' where user_id = A;
  select count(*), min(occ_date) into c, k from public.key_date_candidates('2026-12-06T00:10:00Z') where source_id = '00000000-0000-4000-8000-000000000001' and lead = 0;
  insert into r values ('date: 23:30 default time crossing midnight keeps the right occurrence', c = 1 and k = '2026-12-05', coalesce(k, '') || c);
  update public.notification_preferences set default_time = '09:00' where user_id = A;
  select count(*) into c from public.key_date_candidates('2026-07-01T07:59:00Z') where source_id = '00000000-0000-4000-8000-000000000002' and lead = 0;
  select count(*) into ld from public.key_date_candidates('2026-07-31T08:00:00Z') where source_id = '00000000-0000-4000-8000-000000000002' and lead = 0;
  insert into r values ('date: BST - 09:00 local is 08:00Z', c = 0 and ld = 1, c || '/' || ld);
  -- switches / delete
  update public.notification_preferences set dates_enabled = false where user_id = A;
  select count(*) into c from public.key_date_candidates('2026-12-05T09:00:00Z') where user_id = A;
  insert into r values ('date: off when the dates switch is off', c = 0, c::text);
  update public.notification_preferences set dates_enabled = true, push_enabled = false where user_id = A;
  select count(*) into c from public.key_date_candidates('2026-12-05T09:00:00Z') where user_id = A;
  insert into r values ('date: off when phone notifications are off', c = 0, c::text);
  update public.notification_preferences set push_enabled = true where user_id = A;
  update public.household_info set deleted_at = now() where id = '00000000-0000-4000-8000-000000000001';
  select count(*) into c from public.key_date_candidates('2026-12-05T09:00:00Z') where source_id = '00000000-0000-4000-8000-000000000001';
  insert into r values ('date: deleted dates are ignored', c = 0, c::text);

  -- ===== chores =====
  insert into public.household_info (user_id, id, label, value, category) values
    (A, '00000000-0000-4000-8000-0000000000a1', 'Bins',         '{"e":"weekly","u":"2026-11-28","l":"","x":0,"t":"Green one"}', 'chore'),
    (A, '00000000-0000-4000-8000-0000000000a2', 'Done chore',   '{"e":"","u":"2026-11-28","l":"2026-11-27","x":1,"t":""}', 'chore'),
    (A, '00000000-0000-4000-8000-0000000000a3', 'Tomorrow',     '{"e":"weekly","u":"2026-11-29","l":"","x":0,"t":""}', 'chore'),
    (A, '00000000-0000-4000-8000-0000000000a4', 'No date',      '{"e":"weekly","u":"","l":"","x":0,"t":""}', 'chore'),
    (A, '00000000-0000-4000-8000-0000000000a5', 'Bad chore',    'oops', 'chore'),
    (A, '00000000-0000-4000-8000-0000000000a6', 'Overdue',      '{"e":"weekly","u":"2026-11-20","l":"","x":0,"t":""}', 'chore');
  select count(*), min(body), min(due_date) into c, s, k from public.chore_candidates('2026-11-28T09:00:00Z') where source_id = '00000000-0000-4000-8000-0000000000a1';
  insert into r values ('chore: fires on the day at the default time', c = 1 and s = 'Due today · Green one' and k = '2026-11-28', coalesce(s, '') || c);
  select count(*) into c from public.chore_candidates('2026-11-28T08:59:00Z') where user_id = A;
  insert into r values ('chore: not before the default time', c = 0, c::text);
  select count(*) into c from public.chore_candidates('2026-11-28T09:00:00Z') where source_id in ('00000000-0000-4000-8000-0000000000a2','00000000-0000-4000-8000-0000000000a3','00000000-0000-4000-8000-0000000000a4','00000000-0000-4000-8000-0000000000a5');
  insert into r values ('chore: done, future, undated and malformed chores are skipped', c = 0, c::text);
  select count(*) into c from public.chore_candidates('2026-11-28T09:00:00Z') where source_id = '00000000-0000-4000-8000-0000000000a6';
  insert into r values ('chore: overdue chores do not nag', c = 0, c::text);
  select count(*) into c from public.chore_candidates('2026-11-28T11:01:00Z') where user_id = A;
  insert into r values ('chore: not after the catch-up window', c = 0, c::text);
  select count(*) into c from public.chore_candidates('2026-11-29T09:00:00Z') where source_id = '00000000-0000-4000-8000-0000000000a3';
  insert into r values ('chore: fires on its own due date', c = 1, c::text);
  -- completing a repeating chore moves the due date: the new date gets a new key
  update public.household_info set value = '{"e":"weekly","u":"2026-12-05","l":"2026-11-28","x":0,"t":"Green one"}' where id = '00000000-0000-4000-8000-0000000000a1';
  select count(*) into c from public.chore_candidates('2026-11-28T09:30:00Z') where source_id = '00000000-0000-4000-8000-0000000000a1';
  insert into r values ('chore: completing it today silences today''s reminder', c = 0, c::text);
  select count(*), min(due_date) into c, k from public.chore_candidates('2026-12-05T09:00:00Z') where source_id = '00000000-0000-4000-8000-0000000000a1';
  insert into r values ('chore: next week it fires again with a new due date', c = 1 and k = '2026-12-05', coalesce(k, ''));
  update public.notification_preferences set chores_enabled = false where user_id = A;
  select count(*) into c from public.chore_candidates('2026-12-05T09:00:00Z') where user_id = A;
  insert into r values ('chore: off when the chores switch is off', c = 0, c::text);
  update public.notification_preferences set chores_enabled = true, push_enabled = false where user_id = A;
  select count(*) into c from public.chore_candidates('2026-12-05T09:00:00Z') where user_id = A;
  insert into r values ('chore: off when phone notifications are off', c = 0, c::text);
  update public.notification_preferences set push_enabled = true where user_id = A;
  update public.household_info set deleted_at = now() where id = '00000000-0000-4000-8000-0000000000a1';
  select count(*) into c from public.chore_candidates('2026-12-05T09:00:00Z') where source_id = '00000000-0000-4000-8000-0000000000a1';
  insert into r values ('chore: deleted chores are ignored', c = 0, c::text);
  -- another user's data never leaks into this user's candidates
  select count(*) into c from public.key_date_candidates('2026-12-13T09:00:00Z') where user_id = F;
  insert into r values ('isolation: free user gets none of A''s dates', c = 0, c::text);

  -- ===== existing behaviour untouched =====
  select count(*) into c from public.morning_summary_candidates('2026-11-23T08:10:00Z');
  insert into r values ('existing morning_summary_candidates still callable', c >= 0, '');
  select count(*) into c from public.due_notification_candidates('2026-11-23T09:30:30Z');
  insert into r values ('existing due_notification_candidates still callable', c >= 0, '');

  -- ===== dedupe at the table (the same unique index the edge function relies on) =====
  insert into public.notifications (user_id, type, title, body, dedupe_key) values (A, 'chore', 'Bins', 'Due today', 'chore:x:2026-12-05') on conflict (user_id, dedupe_key) do nothing;
  insert into public.notifications (user_id, type, title, body, dedupe_key) values (A, 'chore', 'Bins', 'Due today', 'chore:x:2026-12-05') on conflict (user_id, dedupe_key) do nothing;
  select count(*) into c from public.notifications where user_id = A and dedupe_key = 'chore:x:2026-12-05';
  insert into r values ('dedupe: the same key is stored once', c = 1, c::text);
  insert into public.notifications (user_id, type, title, body, dedupe_key) values (A, 'evening', 'Evening check-in', '1 task still to do today', 'evening:2026-11-23'), (A, 'date', 'x', 'Today', 'date:x:L0:2026-12-05');
  insert into r values ('new notification types are accepted', true, '');
  begin
    insert into public.notifications (user_id, type, title, body, dedupe_key) values (A, 'bogus', 'x', 'y', 'k1');
    insert into r values ('unknown notification types are still rejected', false, 'accepted');
  exception when check_violation then
    insert into r values ('unknown notification types are still rejected', true, '');
  end;

  select count(*) filter (where ok), coalesce(jsonb_agg(jsonb_build_object('name', name, 'detail', detail)) filter (where not ok), '[]'::jsonb) into passed, failed from r;
  raise exception 'RESULT %', jsonb_build_object('passed', passed, 'failed', failed);
end
$test$;
