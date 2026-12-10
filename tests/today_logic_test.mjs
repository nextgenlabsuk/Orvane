// Today card (0.61.0): todayBrief lines. Run: node tests/today_logic_test.mjs
import { todayBrief, greeting, shortDay, moneyFigure } from '../app/js/today-logic.js';
import { payCfg } from '../app/js/money-logic.js';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
const J = JSON.stringify;
const now = new Date(2026, 11, 10, 9, 15);           // Thu 10 Dec 2026, 09:15
const T = '2026-12-10';
const keys = (l) => l.map((x) => x.key).join(',');
const line = (l, k) => l.find((x) => x.key === k) || null;

/* empty */
ok('empty day: no lines', todayBrief({}, now).length === 0 && todayBrief({ tasks: [], reminders: [], household: [], meals: [], shopping: [], helpers: [] }, now, {}).length === 0);

/* greeting + date */
ok('greeting: morning / afternoon from 12 / evening from 17', greeting(new Date(2026, 11, 10, 9)) === 'Good morning' && greeting(new Date(2026, 11, 10, 12)) === 'Good afternoon' && greeting(new Date(2026, 11, 10, 16, 59)) === 'Good afternoon' && greeting(new Date(2026, 11, 10, 17)) === 'Good evening' && greeting(new Date(2026, 11, 10, 3)) === 'Good evening');
ok('date: Thu 10 Dec', /Thu/.test(shortDay(now)) && /10/.test(shortDay(now)) && /Dec/.test(shortDay(now)), shortDay(now));

/* money */
const bill = (id, title, date, extra = {}) => ({ id, kind: 'bill', title, date, time: '', done: false, repeat: '', createdAt: '2026-11-01T00:00:00Z', ...extra });
const amt = (bid, pence, dd = false) => ({ id: `a-${bid}`, kind: 'amount', title: bid, pence, dd });
const pay = { id: 'p1', kind: 'income', title: 'Wages', pence: 200000, freq: 'monthly', date: '2026-11-28', createdAt: '2026-11-01T00:00:00Z' };
let s = { reminders: [bill('b1', 'Council tax', T)], household: [amt('b1', 12000, true)] };
let l = todayBrief(s, now, { payCfg: 1 });
ok('one bill today: name, amount, direct debit tag', line(l, 'money') && line(l, 'money').text === 'Council tax £120.00 due today · direct debit' && line(l, 'money').href === '#/money', J(l));
ok('…no pay yet: figure = left after bills', /left after bills|Short by/.test(line(l, 'money').sub), line(l, 'money').sub);
s = { reminders: [bill('b1', 'Council tax', T), bill('b2', 'Energy', T), bill('b3', 'Phone', T, { done: true }), bill('b4', 'Rent', '2026-12-11')], household: [amt('b1', 12000), amt('b2', 8050), pay] };
l = todayBrief(s, now, { payCfg: 1 });
ok('two bills today (paid one and tomorrow’s left out): count + total, names in sub', line(l, 'money').text === '2 bills due today · £200.50' && /^Council tax, Energy · /.test(line(l, 'money').sub), J(line(l, 'money')));
ok('…with pay: figure is the safe to spend wording', / safe to spend · .* a day$/.test(line(l, 'money').sub), line(l, 'money').sub);
const fig = moneyFigure([pay], [], T, 1, false);
ok('no bills today but pay set: money line is the figure alone', line(todayBrief({ household: [pay] }, now, { payCfg: 1 }), 'money').text === fig && line(todayBrief({ household: [pay] }, now, { payCfg: 1 }), 'money').sub === '' && /safe to spend/.test(fig), fig);
ok('Money not set up: no money line', !line(todayBrief({ household: [{ id: 'n', kind: 'note', title: 'Wifi' }] }, now, { payCfg: 1 }), 'money'));
// payday edge: pay day 10th = today, a pay month starting today
const cfg = payCfg({ day: 10 });
const payToday = { ...pay, date: '2026-12-10' };
const st = moneyFigure([payToday, amt('r', 50000)], [bill('r', 'Rent', '2026-12-20')], T, cfg, false);
ok('payday edge: pay landing today counts, rent before next payday comes off', /^£1,500\.00 safe to spend/.test(st), st);
const st2 = moneyFigure([{ ...pay, date: '2026-12-11' }, amt('r', 50000)], [bill('r', 'Rent', '2026-12-20')], T, cfg, false);
ok('payday edge: the day before payday is the old month (rent not in it)', !/1,500/.test(st2), st2);
// Premium with a budget → spare after budget
const budget = { id: 'bu', kind: 'budget', title: 'food', pence: 30000 };
ok('Premium with a budget: spare after budget', /spare after budget|short after budget/.test(moneyFigure([pay, budget], [], T, 1, true)), moneyFigure([pay, budget], [], T, 1, true));
ok('Free ignores the budget', !/budget/.test(moneyFigure([pay, budget], [], T, 1, false)));

/* calendar */
const ev = (id, title, time, kind = 'event', date = T, done = false) => ({ id, kind, title, date, time, done });
l = todayBrief({ reminders: [ev('e1', 'Dentist', '10:30')] }, now);
ok('one event: title at time', line(l, 'calendar').text === 'Dentist at 10:30' && line(l, 'calendar').href === '#/planner', J(l));
l = todayBrief({ reminders: [ev('e1', 'School run', '08:30'), ev('e2', 'Dentist', '10:30'), ev('e3', 'Call Mum', '', 'reminder'), ev('e4', 'Done', '11:00', 'event', T, true), ev('e5', 'Tomorrow', '09:00', 'event', '2026-12-11')] }, now);
ok('several: count today, next one after now (past and done left out)', line(l, 'calendar').text === '3 things today' && line(l, 'calendar').sub === 'Next: Dentist 10:30', J(line(l, 'calendar')));
l = todayBrief({ reminders: [ev('e1', 'School run', '08:30'), ev('e2', 'Swim', '09:00')] }, now);
ok('all times passed: says so', line(l, 'calendar').sub === 'All of today’s times have passed');
ok('bills are not calendar lines', !line(todayBrief({ reminders: [bill('b', 'Rent', T)] }, now), 'calendar'));

/* tasks */
const task = (id, date, completed = false) => ({ id, title: id, date, time: '', completed });
l = todayBrief({ tasks: [task('a', T), task('b', T), task('c', '2026-12-08'), task('d', T, true), task('e', '2026-12-12')] }, now);
ok('tasks: today count + overdue in sub', line(l, 'tasks').text === '2 tasks today' && line(l, 'tasks').sub === '1 overdue' && line(l, 'tasks').href === '#/planner', J(line(l, 'tasks')));
l = todayBrief({ tasks: [task('c', '2026-12-08')] }, now);
ok('only overdue: "1 overdue task"', line(l, 'tasks').text === '1 overdue task' && line(l, 'tasks').sub === '');

/* tea */
const meals = [{ id: 'r1', kind: 'recipe', title: 'Spag bol', ingredients: ['Mince', 'Onions', 'Pasta'] }, { id: 'm1', kind: 'plan', date: T, slot: 'dinner', title: 'Spag bol', recipeId: 'r1' }, { id: 'm2', kind: 'plan', date: T, slot: 'lunch', title: 'Soup' }];
l = todayBrief({ meals, shopping: [{ id: 's1', name: 'pasta', checked: false }] }, now);
ok('tea tonight with what is not on the list', line(l, 'tea').text === 'Tea tonight: Spag bol' && line(l, 'tea').sub === 'Not on the list: Mince, Onions' && line(l, 'tea').href === '#/household/meals', J(line(l, 'tea')));
ok('no dinner planned: no tea line (lunch alone doesn’t count)', !line(todayBrief({ meals: [meals[2]] }, now), 'tea'));

/* shopping + partner */
const sh = (id, owner, created, checked = false) => ({ id, name: id, checked, ownerId: owner, createdAt: created });
const shopping = [sh('milk', 'me', '2026-12-08T10:00:00Z'), sh('bread', 'sonya', '2026-12-09T20:00:00Z'), sh('eggs', 'sonya', '2026-12-10T07:00:00Z'), sh('old', 'sonya', '2026-12-01T07:00:00Z'), sh('got', 'sonya', '2026-12-10T07:00:00Z', true)];
l = todayBrief({ shopping }, now, { partner: { id: 'sonya', name: 'Sonya' }, since: '2026-12-09T18:00:00Z' });
ok('shopping: count of what is left', line(l, 'shopping').text === '4 on the shopping list' && line(l, 'shopping').href === '#/household/shopping', J(line(l, 'shopping')));
ok('partner line: only their items added since you last looked, not ones already got', line(l, 'shopping').sub === 'Sonya added 2 since you last looked', line(l, 'shopping').sub);
ok('no partner: no partner line', todayBrief({ shopping }, now, { since: '2026-12-09T18:00:00Z' })[0].sub === '');
ok('nothing left to buy: no shopping line', !line(todayBrief({ shopping: [sh('a', 'me', '', true)] }, now), 'shopping'));

/* helpers */
const kid = (id, name, goal, prize, created) => ({ id, kind: 'child', name, goal, prize, jobs: [], createdAt: created });
const star = (id, child, date) => ({ id, kind: 'star', childId: child, date, name: 'Kind', source: '' });
const helpers = [kid('k1', 'Sam', 5, 'Toy car', '2026-12-01'), kid('k2', 'Ella', 2, 'Chocolate bar', '2026-12-02'), kid('k3', 'Max', 5, '', '2026-12-03'),
  star('s1', 'k1', '2026-12-08'), star('s2', 'k1', T), star('s3', 'k1', T), star('s4', 'k2', '2026-12-09'), star('s5', 'k2', T), star('s6', 'k1', '2026-12-05')];
l = todayBrief({ helpers }, now);
ok('helpers: stars to prize this week, goal reached, two kids then +1', line(l, 'helpers').text === 'Sam: 2 stars to Toy car · Ella: goal reached, Chocolate bar!' && line(l, 'helpers').sub === '+1 more' && line(l, 'helpers').href === '#/household/helpers', J(line(l, 'helpers')));
ok('no prize: "to the goal"', line(todayBrief({ helpers: [helpers[2]] }, now), 'helpers').text === 'Max: 5 stars to the goal');

/* order */
l = todayBrief({ reminders: [bill('b1', 'Council tax', T), ev('e1', 'Dentist', '10:30')], household: [amt('b1', 12000)], tasks: [task('a', T)], meals, shopping, helpers }, now, { payCfg: 1 });
ok('order: money, calendar, tasks, tea, shopping, helpers', keys(l) === 'money,calendar,tasks,tea,shopping,helpers', keys(l));

console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
