import * as W from '../app/js/wellbeing-logic.js';
let pass = 0, fail = 0;
const eq = (a, b, m) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? pass++ : (fail++, console.log('FAIL', m, JSON.stringify(a), '!=', JSON.stringify(b))); };
const T = '2026-11-28';
eq(W.lastDays(T, 3), ['2026-11-26', '2026-11-27', '2026-11-28'], 'lastDays'); eq(W.lastDays('2026-03-01', 2), ['2026-02-28', '2026-03-01'], 'month edge'); eq(W.lastDays(T, 7).length, 7, '7');
eq(W.isDay('2026-02-30'), false, 'bad day');
// normalise
eq(W.normalise({ kind: 'mood', day: T, value: 4 }), { kind: 'mood', day: T, ref: '', value: 4, text: '' }, 'mood ok'); eq(W.normalise({ kind: 'mood', day: T, value: 6 }), null, 'mood range'); eq(W.normalise({ kind: 'mood', day: T, value: 0 }), null, 'mood zero');
eq(W.normalise({ kind: 'water', day: T, value: 0 }).value, 0, 'water zero ok'); eq(W.normalise({ kind: 'water', day: T, value: 31 }), null, 'water cap'); eq(W.normalise({ kind: 'sleep', day: T, value: 450 }).value, 450, 'sleep'); eq(W.normalise({ kind: 'sleep', day: T, value: 2000 }), null, 'sleep cap');
eq(W.normalise({ kind: 'habit', day: T, ref: '' }), null, 'habit needs ref'); eq(W.normalise({ kind: 'habit', day: T, ref: 'abc', value: 9 }).value, 1, 'habit value 1');
eq(W.normalise({ kind: 'habit_def', day: T, text: '  Walk  ' }).text, 'Walk', 'def trim'); eq(W.normalise({ kind: 'habit_def', day: T, text: 'x'.repeat(90) }).text.length, 40, 'def cap'); eq(W.normalise({ kind: 'note', day: T, text: ' ' }), null, 'empty note');
eq(W.normalise({ kind: 'note', day: T, text: 'a'.repeat(900) }).text.length, 500, 'note cap'); eq(W.normalise({ kind: 'x', day: T }), null, 'bad kind'); eq(W.normalise({ kind: 'mood', day: 'nope', value: 3 }), null, 'bad day'); eq(W.normalise({ kind: 'mood', day: T, value: '3' }).value, 3, 'string number'); eq(W.normalise({ kind: 'mood', day: T, value: 'abc' }), null, 'NaN');
// reading
const E = [
  { id: 'a', kind: 'mood', day: T, value: 3, updatedAt: '2026-11-28T08:00:00Z' }, { id: 'b', kind: 'mood', day: T, value: 5, updatedAt: '2026-11-28T09:00:00Z' },
  { id: 'c', kind: 'water', day: T, value: 6, updatedAt: '2026-11-28T09:00:00Z' }, { id: 'd', kind: 'sleep', day: T, value: 450, updatedAt: '2026-11-28T07:00:00Z' },
  { id: 'h1', kind: 'habit_def', day: '2026-11-01', text: 'Walk', createdAt: '2026-11-01T00:00:00Z' }, { id: 'h2', kind: 'habit_def', day: '2026-11-02', text: 'Read', createdAt: '2026-11-02T00:00:00Z' },
  ...['2026-11-28', '2026-11-27', '2026-11-26', '2026-11-24'].map((d, i) => ({ id: 'w' + i, kind: 'habit', ref: 'h1', day: d, value: 1 })),
  { id: 'r1', kind: 'habit', ref: 'h2', day: '2026-11-27', value: 1 },
  { id: 'n1', kind: 'note', day: '2026-11-20', text: 'old', createdAt: '2026-11-20T10:00:00Z' }, { id: 'n2', kind: 'note', day: T, text: 'new', createdAt: '2026-11-28T10:00:00Z' },
];
eq(W.entryFor(E, T, 'mood').value, 5, 'newest duplicate wins'); eq(W.duplicatesOf(E, T, 'mood').map((x) => x.id), ['a'], 'duplicates'); eq(W.entryFor(E, T, 'sleep').value, 450, 'sleep entry'); eq(W.entryFor(E, '2026-01-01', 'mood'), null, 'none');
eq(W.habits(E).map((h) => h.text), ['Walk', 'Read'], 'habit order'); eq(W.notes(E).map((n) => n.text), ['new', 'old'], 'notes newest first');
const t = W.today(E, T); eq([t.mood, t.water, t.sleep, [...t.habitsDone]], [5, 6, 450, ['h1']], 'today'); eq(W.today([], T), { mood: 0, water: 0, sleep: null, habitsDone: new Set() }, 'empty today');
// streaks
eq(W.streak(E, 'h1', T), 3, 'streak 3'); eq(W.streak(E, 'h2', T), 1, 'streak from yesterday'); eq(W.streak(E, 'h1', '2026-11-29'), 3, 'streak survives not-yet-done today'); eq(W.streak(E, 'h1', '2026-12-05'), 0, 'streak broken'); eq(W.streak(E, 'nope', T), 0, 'no habit');
// history
const h = W.history(E, T, 7);
eq([h.days.length, h.moodDays, h.waterDays, h.sleepDays, h.avgMood, h.avgWater, h.avgSleep, h.loggedDays], [7, 1, 1, 1, 5, 6, 450, 4], 'history summary');
eq(h.habitStats.map((s) => [s.name, s.done, s.of, s.streak]), [['Walk', 4, 7, 3], ['Read', 1, 7, 1]], 'habit stats'); eq(h.habitStats[0].dots, [false, false, true, false, true, true, true], 'dots');
eq([h.maxWater, h.maxSleep], [6, 450], 'maxes'); eq(W.history([], T, 30).avgMood, null, 'empty history'); eq(W.history([], T, 30).loggedDays, 0, 'empty logged');
// format
eq(W.fmtSleep(450), '7h 30m', 'fmt'); eq(W.fmtSleep(480), '8h', 'fmt h'); eq(W.fmtSleep(null), '', 'fmt null'); eq(W.splitSleep(450), { h: 7, m: 30 }, 'split'); eq(W.splitSleep(0), { h: 0, m: 0 }, 'split 0'); eq(W.moodLabel(4), 'Good', 'mood label'); eq(W.moodLabel(0), 'Not logged', 'mood none'); eq(W.rounded(6.666, 1), 6.7, 'round');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
