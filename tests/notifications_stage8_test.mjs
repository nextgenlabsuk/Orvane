// Stage 8 client rules. Mirrors supabase/tests/notifications_upgrade_test.sql case by case.
// Run: TZ=Europe/London node tests/notifications_stage8_test.mjs
import { computeEveningSummary, computeKeyDateNotifications, computeChoreNotifications, computeNotifications } from '../app/js/schedule.js';
import { occursOn } from '../app/js/household-logic.js';
import { toRow, fromRow, settingsToRows, rowsToSettings } from '../app/js/mapping.js';
import { createHash } from 'node:crypto';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log((c ? 'PASS' : 'FAIL') + ' | ' + n + (c ? '' : ' | ' + d)); };
const L = (y, m, d, hh, mm = 0) => new Date(y, m - 1, d, hh, mm, 0);
const prefs = { tasks: true, appointments: true, reminders: true, bills: true, leadMinutes: [0], defaultTime: '09:00', eveningSummary: true, eveningTime: '19:00', dates: true, chores: true };

/* ---------- evening summary ---------- */
const tasks = [{ id: 't1', title: 'Overdue', date: '2026-11-20', completed: false }, { id: 't2', title: 'Today', date: '2026-11-23', completed: false }, { id: 't3', title: 'Done', date: '2026-11-23', completed: true }, { id: 't4', title: 'Future', date: '2026-11-30', completed: false }];
const rems = [{ id: 'r1', title: 'Ring dentist', kind: 'reminder', date: '2026-11-23', done: false }, { id: 'r2', title: 'Energy', kind: 'bill', date: '2026-11-23', done: false }, { id: 'r3', title: 'Old bill', kind: 'bill', date: '2026-11-22', done: false }, { id: 'r4', title: 'Dentist', kind: 'event', date: '2026-11-23', done: false }];
const ev = (now, over = {}) => computeEveningSummary({ now, tasks, reminders: rems, prefs, premium: true, ...over });
ok('evening: nothing before 19:00', ev(L(2026, 11, 23, 18, 59)).length === 0);
const e1 = ev(L(2026, 11, 23, 19, 0));
ok('evening: fires at 19:00 once', e1.length === 1);
ok('evening: same body as SQL (overdue + today tasks, reminders, bills; events excluded)', e1[0].body === '2 tasks, 1 reminder, 1 bill still to do today', e1[0] && e1[0].body);
ok('evening: key evening:<local date>, type evening, title', e1[0].dedupeKey === 'evening:2026-11-23' && e1[0].type === 'evening' && e1[0].title === 'Evening check-in');
ok('evening: still inside the window at 20:59', ev(L(2026, 11, 23, 20, 59)).length === 1);
ok('evening: closed at 21:00', ev(L(2026, 11, 23, 21, 0)).length === 0);
ok('evening: free user never', ev(L(2026, 11, 23, 19, 30), { premium: false }).length === 0);
ok('evening: switch off', ev(L(2026, 11, 23, 19, 30), { prefs: { ...prefs, eveningSummary: false } }).length === 0);
ok('evening: existing key suppresses', ev(L(2026, 11, 23, 19, 30), { existingKeys: ['evening:2026-11-23'] }).length === 0);
ok('evening: repeated runs give the same key', ev(L(2026, 11, 23, 19, 5))[0].dedupeKey === ev(L(2026, 11, 23, 19, 55))[0].dedupeKey);
ok('evening: all done = silence', computeEveningSummary({ now: L(2026, 11, 23, 19), tasks: tasks.map((t) => ({ ...t, completed: true })), reminders: rems.map((r) => ({ ...r, done: true })), prefs, premium: true }).length === 0);
const summerTask = [{ id: 's', title: 'Summer', date: '2026-07-01', completed: false }];
ok('evening: BST 19:00 local (needs TZ=Europe/London)', process.env.TZ !== 'Europe/London' || (computeEveningSummary({ now: L(2026, 7, 1, 18, 59), tasks: summerTask, reminders: [], prefs, premium: true }).length === 0 && computeEveningSummary({ now: L(2026, 7, 1, 19, 0), tasks: summerTask, reminders: [], prefs, premium: true }).length === 1));
const late = { ...prefs, eveningTime: '23:30' };
const lateRun = computeEveningSummary({ now: L(2026, 11, 24, 0, 10), tasks, reminders: rems, prefs: late, premium: true });
ok('evening: 23:30 setting fires at 00:10 with YESTERDAY\'s key', lateRun.length === 1 && lateRun[0].dedupeKey === 'evening:2026-11-23', JSON.stringify(lateRun));
ok('evening: deleted/removed tasks simply aren\'t passed in', computeEveningSummary({ now: L(2026, 11, 23, 19), tasks: [], reminders: [], prefs, premium: true }).length === 0);

/* ---------- key dates ---------- */
const hh = (id, date, repeat = '', text = '') => ({ id, kind: 'date', title: id, date, repeat, text });
const kd = (now, items, over = {}) => computeKeyDateNotifications({ now, household: items, prefs: { ...prefs, ...over } });
const ann = hh('ann', '2020-12-05', 'yearly', 'Book table');
let r = kd(L(2026, 11, 28, 9), [ann]);
ok('date: 7 days before at 09:00 with SQL wording and key', r.length === 1 && r[0].body === 'In 7 days · Book table' && r[0].dedupeKey === 'date:ann:L7:2026-12-05' && r[0].type === 'date' && r[0].sourceType === 'household', JSON.stringify(r));
ok('date: not before default time', kd(L(2026, 11, 28, 8, 59), [ann]).length === 0);
ok('date: inside catch-up (10:59)', kd(L(2026, 11, 28, 10, 59), [ann]).length === 1);
ok('date: outside catch-up (11:01)', kd(L(2026, 11, 28, 11, 1), [ann]).length === 0);
r = kd(L(2026, 12, 5, 9), [ann]);
ok('date: on the day says Today, key L0', r.length === 1 && r[0].body === 'Today · Book table' && r[0].dedupeKey === 'date:ann:L0:2026-12-05', JSON.stringify(r));
ok('date: nothing on other days', kd(L(2026, 12, 2, 9), [ann]).length === 0);
ok('date: yearly fires next year with a new key', kd(L(2027, 12, 5, 9), [ann])[0].dedupeKey === 'date:ann:L0:2027-12-05');
ok('date: repeated runs same key', kd(L(2026, 12, 5, 9, 30), [ann])[0].dedupeKey === kd(L(2026, 12, 5, 10, 30), [ann])[0].dedupeKey);
const rent = hh('rent', '2026-01-31', 'monthly'), leap = hh('leap', '2024-02-29', 'yearly'), one = hh('one', '2026-12-20'), later = hh('later', '2027-06-01', 'yearly');
ok('date: monthly 31st on 28 Feb', kd(L(2026, 2, 28, 9), [rent]).some((n) => n.dedupeKey === 'date:rent:L0:2026-02-28'));
ok('date: monthly 31st not on 27 Feb', !kd(L(2026, 2, 27, 9), [rent]).some((n) => n.dedupeKey.includes(':L0:')));
ok('date: monthly 31st on 30 Apr', kd(L(2026, 4, 30, 9), [rent]).some((n) => n.dedupeKey === 'date:rent:L0:2026-04-30'));
ok('date: 29 Feb birthday on 28 Feb 2027', kd(L(2027, 2, 28, 9), [leap]).some((n) => n.dedupeKey === 'date:leap:L0:2027-02-28'));
ok('date: 29 Feb birthday on 29 Feb 2028', kd(L(2028, 2, 29, 9), [leap]).some((n) => n.dedupeKey === 'date:leap:L0:2028-02-29'));
ok('date: not on 28 Feb 2028', !kd(L(2028, 2, 28, 9), [leap]).some((n) => n.dedupeKey.includes(':L0:')));
ok('date: one-off 7-day reminder', kd(L(2026, 12, 13, 9), [one]).some((n) => n.dedupeKey === 'date:one:L7:2026-12-20'));
ok('date: one-off never repeats', kd(L(2027, 12, 13, 9), [one]).length === 0);
ok('date: repeating date waits for its start', kd(L(2026, 6, 1, 9), [later]).length === 0);
ok('date: bad / missing dates ignored', kd(L(2026, 11, 28, 9), [{ id: 'x', kind: 'date', title: 'x', date: '2026-02-30', repeat: '' }, { id: 'y', kind: 'note', title: 'n', text: 'z' }]).length === 0);
const lateDef = kd(L(2026, 12, 6, 0, 10), [ann], { defaultTime: '23:30' });
ok('date: 23:30 default time past midnight keeps the right occurrence', lateDef.length === 1 && lateDef[0].dedupeKey === 'date:ann:L0:2026-12-05', JSON.stringify(lateDef));
ok('date: switch off', kd(L(2026, 12, 5, 9), [ann], { dates: false }).length === 0);
ok('date: existing key suppresses', computeKeyDateNotifications({ now: L(2026, 12, 5, 9), household: [ann], prefs, existingKeys: ['date:ann:L0:2026-12-05'] }).length === 0);
ok('date: BST 09:00 local (needs TZ=Europe/London)', process.env.TZ !== 'Europe/London' || (kd(L(2026, 7, 31, 8, 59), [rent]).filter((n) => n.dedupeKey.includes(':L0:')).length === 0 && kd(L(2026, 7, 31, 9, 0), [rent]).filter((n) => n.dedupeKey.includes(':L0:')).length === 1));

/* ---------- chores ---------- */
const ch = (id, due, over = {}) => ({ id, kind: 'chore', title: id, every: 'weekly', due, lastDone: '', done: false, text: '', ...over });
const cn = (now, items, over = {}) => computeChoreNotifications({ now, household: items, prefs: { ...prefs, ...over } });
r = cn(L(2026, 11, 28, 9), [ch('bins', '2026-11-28', { text: 'Green one' })]);
ok('chore: fires on the day with SQL wording and key', r.length === 1 && r[0].body === 'Due today · Green one' && r[0].dedupeKey === 'chore:bins:2026-11-28' && r[0].type === 'chore', JSON.stringify(r));
ok('chore: not before default time', cn(L(2026, 11, 28, 8, 59), [ch('bins', '2026-11-28')]).length === 0);
ok('chore: done / future / undated / overdue skipped', cn(L(2026, 11, 28, 9), [ch('a', '2026-11-28', { done: true, every: '' }), ch('b', '2026-11-29'), ch('c', ''), ch('d', '2026-11-20')]).length === 0);
ok('chore: outside catch-up', cn(L(2026, 11, 28, 11, 1), [ch('bins', '2026-11-28')]).length === 0);
ok('chore: completing silences today, next week gets a NEW key', cn(L(2026, 11, 28, 9, 30), [ch('bins', '2026-12-05', { lastDone: '2026-11-28' })]).length === 0 && cn(L(2026, 12, 5, 9), [ch('bins', '2026-12-05')])[0].dedupeKey === 'chore:bins:2026-12-05');
ok('chore: switch off', cn(L(2026, 11, 28, 9), [ch('bins', '2026-11-28')], { chores: false }).length === 0);
ok('chore: existing key suppresses', computeChoreNotifications({ now: L(2026, 11, 28, 9), household: [ch('bins', '2026-11-28')], prefs, existingKeys: ['chore:bins:2026-11-28'] }).length === 0);

/* ---------- originals untouched ---------- */
const t0 = { id: 't1', title: 'Task', date: '2026-11-23', time: '09:30', completed: false };
const orig = computeNotifications({ now: L(2026, 11, 23, 9, 30), tasks: [t0], reminders: [], prefs, premium: false, existingKeys: [] });
ok('original task rule unchanged', orig.length === 1 && orig[0].dedupeKey === 'task:t1:L0:2026-11-23T09:30' && orig[0].body === 'Due now');
ok('new rules never emit original types', [...ev(L(2026, 11, 23, 19)), ...kd(L(2026, 12, 5, 9), [ann]), ...cn(L(2026, 11, 28, 9), [ch('b', '2026-11-28')])].every((n) => ['evening', 'date', 'chore'].includes(n.type)));
const allKeys = [...ev(L(2026, 11, 23, 19)), ...kd(L(2026, 12, 5, 9), [ann]), ...cn(L(2026, 11, 28, 9), [ch('b', '2026-11-28')]), ...orig].map((n) => n.dedupeKey);
ok('keys never collide across kinds and are under 200 chars', new Set(allKeys).size === allKeys.length && allKeys.every((k) => k.length < 200));

/* ---------- settings mapping ---------- */
const settings = { name: 'L', onboarded: true, premiumInterest: false, memoryPaused: true, updatedAt: '2026-01-01T00:00:00Z', notify: { push: true, tasks: true, appointments: true, reminders: true, bills: true, leadMinutes: [0], defaultTime: '09:00', morningSummary: false, morningTime: '08:00', eveningSummary: true, eveningTime: '20:15', dates: false, chores: true } };
const rows = settingsToRows(settings, 'Europe/London').notify;
ok('settings -> row carries the four new preferences', rows.evening_summary_enabled === true && rows.evening_summary_time === '20:15' && rows.dates_enabled === false && rows.chores_enabled === true, JSON.stringify(rows));
const back = rowsToSettings({ notify: { ...rows, default_time: '09:00:00', morning_summary_time: '08:00:00', evening_summary_time: '20:15:00' } }, settings).notify;
ok('row -> settings round trip', back.eveningSummary === true && back.eveningTime === '20:15' && back.dates === false && back.chores === true, JSON.stringify(back));
ok('older rows without the columns default dates/chores ON and evening OFF', (() => { const b = rowsToSettings({ notify: { push_enabled: true, tasks_enabled: true, appointments_enabled: true, reminders_enabled: true, bills_enabled: true, lead_minutes: [0], default_time: '09:00:00' } }, settings).notify; return b.dates === true && b.chores === true && b.eveningSummary === false && b.eveningTime === '19:00'; })());
const nrow = toRow('notifications', { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', type: 'chore', title: 'Bins', body: 'Due today', sourceType: 'household', sourceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', dedupeKey: 'chore:b:2026-11-28', createdAt: '2026-11-28T09:00:00Z', readAt: '', dismissedAt: '' }, 'u1');
ok('new notification type maps to a row', nrow.type === 'chore' && nrow.dedupe_key === 'chore:b:2026-11-28' && nrow.source_type === 'household');

/* ---------- occursOn matches the SQL function (sweep; compare the printed fingerprints with the live database) ---------- */
const days = []; for (let d = new Date(2026, 0, 1); d <= new Date(2029, 11, 31); d.setDate(d.getDate() + 1)) days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
const fp = {};
for (const d of ['2024-02-29', '2026-01-31', '2025-03-15', '2020-12-05', '2026-12-31', '2026-05-30']) for (const rep of ['', 'yearly', 'monthly']) {
  const hits = days.filter((o) => occursOn({ date: d, repeat: rep }, o));
  fp[`${d}|${rep}`] = `${hits.length}:${createHash('md5').update(hits.join(',')).digest('hex')}`;
}
if (process.env.PRINT_FP) console.log(JSON.stringify(fp));
// Fingerprints produced by the LIVE database function dm_occurs_on() over the same 6 dates x 3 repeats x 1,461 days (26,298 checks).
const FROM_DATABASE = {"2024-02-29|":"0:d41d8cd98f00b204e9800998ecf8427e","2024-02-29|yearly":"4:ff6676e2d0aadd2a4f46ca5088679a42","2024-02-29|monthly":"48:2b5e7be6bb0309462705ae2ddf900e9a","2026-01-31|":"1:43b28c9316fe0b98820e813db83773bd","2026-01-31|yearly":"4:af7c0d33983286b1448c76bcbcc438f6","2026-01-31|monthly":"48:f8d4edffe9b4b9460bb72976df188ad4","2025-03-15|":"0:d41d8cd98f00b204e9800998ecf8427e","2025-03-15|yearly":"4:a4df0f8881c02876b18ca8c330443860","2025-03-15|monthly":"48:74131b46e084bd81c9b8a62759514ba1","2020-12-05|":"0:d41d8cd98f00b204e9800998ecf8427e","2020-12-05|yearly":"4:8c6e22ac3a9e466a9883e14cf2d033dd","2020-12-05|monthly":"48:3a0843d78a10e5441c37cf6a5ebd4f99","2026-12-31|":"1:103b1b3a0c89794e166505da0a4b4ea3","2026-12-31|yearly":"4:28028f78a0e924ca33feb399c0a84aa1","2026-12-31|monthly":"37:ec5083e0d3c79c20b2a2ff1c71d95279","2026-05-30|":"1:7f8168b53b514241b3788a3f5cd7237f","2026-05-30|yearly":"4:d3a538ba10e4f384a5f16f14d33e4b04","2026-05-30|monthly":"44:a9c2dc78ee45ec603968faebe66cbcc7"};
ok('occursOn matches the database function dm_occurs_on() on all 26,298 date checks', Object.keys(fp).length === 18 && Object.entries(FROM_DATABASE).every(([k, v]) => fp[k] === v), JSON.stringify(Object.entries(FROM_DATABASE).filter(([k, v]) => fp[k] !== v).map(([k]) => k)));
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
