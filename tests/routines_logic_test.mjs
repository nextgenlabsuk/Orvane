import * as L from '../app/js/routines-logic.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
const mk = (o = {}) => L.normalise({ name: 'Morning', repeat: 'daily', steps: ['a', 'b', 'c'], ...o }, '2026-11-30');

ok(L.normalise(null) === null && L.normalise({}) === null && L.normalise({ name: '  ' }) === null, 'rejects junk');
ok(L.normalise({ name: 'X', repeat: 'weekly', days: [] }) === null, 'weekly needs a day');
eq(L.normalise({ name: 'x'.repeat(99) }).name.length, 40, 'name capped');
eq(mk({ steps: Array.from({ length: 30 }, (_, i) => `s${i}`) }).steps.length, 12, 'steps capped at 12');
eq(mk({ steps: ['', '  ', 'ok'] }).steps.map((s) => s.text), ['ok'], 'blank steps dropped');
eq(mk({ steps: ['y'.repeat(200)] }).steps[0].text.length, 60, 'step capped');
const dup = mk({ steps: [{ id: 'same', text: 'a' }, { id: 'same', text: 'b' }] }); ok(dup.steps[0].id !== dup.steps[1].id, 'duplicate step ids fixed');
eq(mk({ repeat: 'weekly', days: [5, 1, 1, 9, -1, 'x', 0] }).days, [1, 5, 0], 'days cleaned, Monday-first');
eq(mk({ repeat: 'daily', days: [1] }).days, [], 'daily has no days');
eq(mk({ time: '25:00' }).time, '', 'bad time dropped'); eq(mk({ time: '07:05' }).time, '07:05', 'good time kept');
ok(mk({ repeat: 'bogus' }).repeat === 'daily', 'unknown repeat → daily');
ok(!/<|>/.test(JSON.stringify(mk({ name: 'ok' }))) , 'sanity');

// scheduling: 2026-11-30 is a Monday
eq(L.weekday('2026-11-30'), 1, 'weekday Monday');
const wk = mk({ repeat: 'weekly', days: [1, 3] });
ok(L.scheduledOn(wk, '2026-11-30') && !L.scheduledOn(wk, '2026-12-01') && L.scheduledOn(wk, '2026-12-02'), 'weekly schedule');
ok(L.scheduledOn(mk(), '2026-12-05'), 'daily every day');
ok(!L.scheduledOn(mk({ paused: true }), '2026-11-30'), 'paused never scheduled');
eq(L.addDays('2026-12-31', 1), '2027-01-01', 'addDays year'); eq(L.addDays('2026-03-01', -1), '2026-02-28', 'addDays month');
eq(L.addDays('2026-03-29', 1), '2026-03-30', 'addDays across DST');

// progress + toggling
let r = mk(); const [a, b, c] = r.steps.map((s) => s.id); const D = '2026-11-30';
eq(L.progress(r, D), { done: 0, total: 3, pct: 0, complete: false }, 'empty progress');
r = { ...r, log: L.withStep(r, D, a, true) }; eq(L.progress(r, D).done, 1, 'tick one');
r = { ...r, log: L.withStep(r, D, a, true) }; eq(L.progress(r, D).done, 1, 'tick twice is idempotent');
r = { ...r, log: L.withStep(r, D, 'nope', true) }; eq(L.progress(r, D).done, 1, 'unknown step ignored');
r = { ...r, log: L.withStep(r, D, a, false) }; eq(Object.keys(r.log), [], 'untick removes empty day');
r = { ...r, log: L.withAll(r, D, true) }; ok(L.progress(r, D).complete && L.progress(r, D).pct === 100, 'mark all');
r = { ...r, log: L.withAll(r, D, false) }; eq(L.progress(r, D).done, 0, 'reset day');
const orig = mk(); const frozen = JSON.stringify(orig); L.withStep(orig, D, a, true); eq(JSON.stringify(orig), frozen, 'no mutation');
eq(L.progress(mk({ steps: [] }), D).complete, false, 'no steps is never complete');

// log hygiene
const old = L.cleanLog({ '2020-01-01': [a], '2026-11-29': [a, a, 'gone'], 'bad': [a] }, r.steps, D);
eq(Object.keys(old), ['2026-11-29'], 'old/bad days pruned'); eq(old['2026-11-29'], [a], 'dupes and dead ids removed');
const edited = L.normalise({ ...r, steps: [r.steps[0]], log: { [D]: [a, b] } }, D); eq(edited.log[D], [a], 'deleting a step drops its ticks');

// history + streak
let s = mk(); const ids = s.steps.map((x) => x.id);
const full = (day) => ids;
s = { ...s, log: { '2026-11-28': ids, '2026-11-29': ids, '2026-11-30': ids } };
eq(L.streak(s, D), 3, 'streak 3 incl today');
s = { ...s, log: { '2026-11-28': ids, '2026-11-29': ids } }; eq(L.streak(s, D), 2, 'today unfinished keeps streak');
s = { ...s, log: { '2026-11-28': ids } }; eq(L.streak(s, D), 0, 'missed yesterday breaks it');
const w = mk({ repeat: 'weekly', days: [1] }); const wi = w.steps.map((x) => x.id);
eq(L.streak({ ...w, log: { '2026-11-23': wi, '2026-11-30': wi } }, D), 2, 'weekly streak skips unscheduled days');
const h = L.history({ ...w, log: { '2026-11-30': wi } }, D, 14); eq(h.length, 14, '14 days'); eq(h[13].day, D, 'newest last'); ok(h[13].complete && h[13].scheduled && !h[12].scheduled, 'history flags');
const sum = L.summaryToday([mk(), L.normalise({ name: 'B', repeat: 'weekly', days: [3], steps: ['x'] }), { ...mk(), steps: [] }], D);
eq(sum.routines, 1, 'summary counts only due routines with steps');
eq(L.describeSchedule(mk({ time: '07:30' })), 'Every day · 07:30', 'describe daily');
eq(L.describeSchedule(mk({ repeat: 'weekly', days: [1, 2, 3, 4, 5] })), 'Weekdays', 'describe weekdays');
eq(L.describeSchedule(mk({ repeat: 'weekly', days: [6, 0] })), 'Weekends', 'describe weekends');
eq(L.describeSchedule(mk({ repeat: 'weekly', days: [1, 3] })), 'Mon, Wed', 'describe days');
eq(L.describeSchedule(mk({ paused: true })), 'Paused', 'describe paused');

// notifications
const rr = [{ id: 'r1', ...mk({ time: '07:30' }) }, { id: 'r2', ...mk({ name: 'Late', time: '21:00' }) }, { id: 'r3', ...mk({ name: 'None' }) }, { id: 'r4', ...mk({ name: 'Paused', time: '06:00', paused: true }) }];
const at = (h, m) => new Date(2026, 10, 30, h, m);
eq(L.computeRoutineNotifications({ now: at(7, 29), routines: rr }).length, 0, 'before time: none');
const n1 = L.computeRoutineNotifications({ now: at(8, 0), routines: rr }); eq(n1.length, 1, 'after time: one');
ok(n1[0].dedupeKey === 'routine|r1|2026-11-30' && n1[0].type === 'system' && n1[0].body === '0 of 3 steps done', 'notification shape');
eq(L.computeRoutineNotifications({ now: at(8, 0), routines: rr, existingKeys: [n1[0].dedupeKey] }).length, 0, 'deduped');
const done = [{ id: 'r1', ...mk({ time: '07:30' }), log: { '2026-11-30': ids } }]; done[0].log = { '2026-11-30': done[0].steps.map((x) => x.id) };
eq(L.computeRoutineNotifications({ now: at(8, 0), routines: done }).length, 0, 'complete routine: none');
eq(L.computeRoutineNotifications({ now: at(22, 0), routines: rr }).length, 2, 'later: both timed routines');
ok(n1[0].title.length <= 160 && n1[0].body.length <= 300, 'fits DB limits');
for (const st of L.STARTERS) ok(L.normalise({ ...st, days: st.days }) !== null, `starter valid: ${st.name}`);
console.log(`routines_logic: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
