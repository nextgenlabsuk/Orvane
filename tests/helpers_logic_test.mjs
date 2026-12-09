// Little Helpers logic (0.58.0). Run: node tests/helpers_logic_test.mjs
import * as H from '../app/js/helpers-logic.js';
import { toRow, fromRow } from '../app/js/mapping.js';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
const J = JSON.stringify;

const c = { id: '11111111-1111-4111-8111-111111111111', createdAt: '2026-12-01T00:00:00Z', ...H.normalise({ kind: 'child', name: '  Sam  ', emoji: '🚀', colour: 'green', goal: 3, prize: 'Toy car', starPence: 10, moneyPence: 100, jobs: ['Make my bed', 'make my bed', ' Feed the cat ', ''] }) };
ok('child: cleaned, jobs de-duplicated', c.name === 'Sam' && J(c.jobs) === J(['Make my bed', 'Feed the cat']) && c.goal === 3 && c.prize === 'Toy car');
ok('child: unknown emoji/colour fall back, bad goal → 10', (() => { const x = H.normalise({ kind: 'child', name: 'A', emoji: 'x', colour: 'red', goal: 500 }); return x.emoji === H.EMOJIS[0] && x.colour === H.COLOURS[0] && x.goal === 10; })());
ok('child: needs a name', H.normalise({ kind: 'child', name: '  ' }) === null);
ok('star: needs a child and a date', H.normalise({ kind: 'star', childId: '', date: '2026-12-09' }) === null && H.normalise({ kind: 'star', childId: 'c', date: 'x' }) === null);
ok('payout: needs whole pence', H.normalise({ kind: 'payout', childId: 'c', date: '2026-12-09', pence: 1.5 }) === null);
ok('week starts Monday', H.weekStart('2026-12-09') === '2026-12-07' && H.weekStart('2026-12-13') === '2026-12-07' && H.weekStart('2026-12-14') === '2026-12-14');

const S = (id, date, name = 'Kind', source = '') => ({ id, ...H.normalise({ kind: 'star', childId: c.id, date, name, source }) });
const L = [c, S('a', '2026-12-07'), S('b', '2026-12-09', 'Make my bed', 'job'), S('c', '2026-12-09'), S('old', '2026-12-02'), S('old2', '2026-12-03'), S('old3', '2026-12-04'),
  { id: 'gone', ...S('x', '2026-12-08'), deletedAt: '2026-12-08T10:00:00Z' }, { id: 'p', ...H.normalise({ kind: 'payout', childId: c.id, date: '2026-12-08', pence: 50 }) }];
const w = H.weekStatus(L, c, '2026-12-09');
ok('this week: 3 stars (deleted ignored), goal reached', w.count === 3 && w.reached && w.left === 0 && w.pct === 100, J(w));
const jt = H.jobsToday(L, c, '2026-12-09');
ok('today’s jobs: bed done, cat not', jt[0].star && jt[0].star.id === 'b' && jt[1].star === null);
ok('jobs: a reason star with the same name doesn’t count as the job', H.jobsToday([c, S('z', '2026-12-09', 'Feed the cat')], c, '2026-12-09')[1].star === null);
const pw = H.pastWeeks(L, c, '2026-12-09', 4);
ok('past weeks: only from the first star, newest first', J(pw) === J([{ from: '2026-11-30', count: 3, reached: true }]), J(pw));
const pm = H.pocketMoney(L, c, '2026-12-09');
ok('pocket money: 6 stars × 10p + 2 goals × £1 − £0.50 paid', pm.earned === 260 && pm.paid === 50 && pm.owed === 210 && pm.thisWeek === 130, J(pm));
ok('pocket money off when no amounts', H.pocketMoney(L, { ...c, starPence: null, moneyPence: null }, '2026-12-09').on === false);
ok('last week shows on Monday and Tuesday only', H.lastWeek(L, c, '2026-12-08').count === 3 && H.lastWeek(L, c, '2026-12-10') === null);
ok('children sorted by when they were added', J(H.children([{ ...c, id: 'b2', name: 'Zed', createdAt: '2026-12-02' }, c]).map((x) => x.name)) === J(['Sam', 'Zed']));

// Sync mapping round trip
const ctx = { userId: '22222222-2222-4222-8222-222222222222', circleId: '33333333-3333-4333-8333-333333333333' };
const rowC = toRow('helpers', { ...c, updatedAt: '2026-12-09T09:00:00Z' }, ctx.userId, ctx);
const backC = fromRow('helpers', { ...rowC, user_id: ctx.userId });
ok('mapping: child round trip', backC.name === 'Sam' && backC.goal === 3 && backC.starPence === 10 && backC.moneyPence === 100 && J(backC.jobs) === J(c.jobs) && rowC.circle_id === ctx.circleId && rowC.child_id === null, J(rowC));
const st = { id: '44444444-4444-4444-8444-444444444444', ...H.normalise({ kind: 'star', childId: c.id, date: '2026-12-09', name: 'Kind' }), updatedAt: '2026-12-09T09:00:00Z' };
const rowS = toRow('helpers', st, ctx.userId, ctx); const backS = fromRow('helpers', { ...rowS, user_id: ctx.userId });
ok('mapping: star round trip', rowS.child_id === c.id && rowS.day === '2026-12-09' && backS.kind === 'star' && backS.childId === c.id && backS.name === 'Kind' && rowS.goal === null, J(rowS));
ok('mapping: table name', (await import('../app/js/mapping.js')).tableFor('helpers') === 'helpers');

console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
