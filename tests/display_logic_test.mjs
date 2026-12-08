// Kitchen Display (0.39.0): pure logic in app/js/display-logic.js
const L = await import('../app/js/display-logic.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const at = (h, m = 0) => { const d = new Date(2026, 11, 8, h, m); return d; };
ok(L.mealFocus(at(7)) === 'breakfast' && L.mealFocus(at(10, 59)) === 'breakfast', 'breakfast in the morning');
ok(L.mealFocus(at(11)) === 'lunch' && L.mealFocus(at(15, 59)) === 'lunch', 'lunch late morning to 4pm');
ok(L.mealFocus(at(16)) === 'dinner' && L.mealFocus(at(23)) === 'dinner', 'dinner plan from 4pm');
ok(JSON.stringify(L.clockParts(at(7, 5))) === '{"hm":"7:05","ampm":"am"}', '7:05 am');
ok(JSON.stringify(L.clockParts(at(0, 0))) === '{"hm":"12:00","ampm":"am"}', 'midnight is 12:00 am');
ok(JSON.stringify(L.clockParts(at(12, 30))) === '{"hm":"12:30","ampm":"pm"}', 'half twelve is pm');
ok(JSON.stringify(L.clockParts(at(17, 18))) === '{"hm":"5:18","ampm":"pm"}', '5:18 pm');
ok(L.longDate(at(9)) === 'Tuesday 8 December', 'long date');
ok(L.shortTime('09:15') === '9:15' && L.shortTime('18:30') === '6:30pm' && L.shortTime('12:00') === '12:00pm' && L.shortTime('x') === '', 'short times');
ok(L.binMessage({ day: 'tomorrow', label: 'Recycling' }, at(9)).title === 'Bin day tomorrow', 'bins tomorrow, morning');
ok(L.binMessage({ day: 'tomorrow', label: 'Recycling' }, at(17)).title === 'Bins out tonight', 'bins tomorrow, evening → out tonight');
ok(L.binMessage({ day: 'today' }, at(7)).title === 'Bin day today' && L.binMessage({ day: 'today' }, at(18)) === null, 'bin day today, gone by evening');
ok(L.binMessage(null, at(9)) === null && L.binMessage({}, at(9)) === null, 'no bin, no card');
ok(L.resolveTheme('day', 'dark', false) === 'day' && L.resolveTheme('night', 'light', true) === 'night', '?theme wins');
ok(L.resolveTheme(null, 'light', false) === 'day' && L.resolveTheme(null, 'dark', true) === 'night', 'saved Hivora choice next');
ok(L.resolveTheme(null, 'auto', true) === 'day' && L.resolveTheme(null, null, false) === 'night', 'then the system setting');
ok(JSON.stringify(L.capList([1, 2, 3, 4], 3)) === '{"shown":[1,2,3],"more":1}' && L.capList(null, 3).more === 0, 'capList');
ok(L.choresSummary([{ done: true }, { done: false }]) === '1 left · tap to tick' && L.choresSummary([{ done: true }]) === 'All done!' && L.choresSummary([]) === '', 'chores summary');
ok(L.atTime('17:30', at(9)).getHours() === 17 && L.atTime('25:00', at(9)).getHours() === 9 && L.atTime('', at(9)).getHours() === 9, 'atTime');
// ---- Stage 3: real items → display ----
const T = '2026-12-08';
const hh = [
  { id: 'a', kind: 'chore', title: 'Hoover downstairs', every: 'weekly', due: '2026-12-08', lastDone: '', done: false },
  { id: 'b', kind: 'chore', title: 'Clean the fridge', every: 'monthly', due: '2026-12-05', lastDone: '', done: false },            // overdue
  { id: 'c', kind: 'chore', title: 'Change the bedding', every: 'weekly', due: '2026-12-15', lastDone: '2026-12-08', done: false },   // ticked today (moved on)
  { id: 'd', kind: 'chore', title: 'Fix the shelf', every: '', due: '', lastDone: '2026-12-08', done: true },                       // one-off done today
  { id: 'e', kind: 'chore', title: 'Sort the loft', every: '', due: '', lastDone: '2026-12-01', done: true },                       // done last week: hidden
  { id: 'f', kind: 'chore', title: 'Descale the kettle', every: '', due: '', lastDone: '', done: false },                          // any time
  { id: 'g', kind: 'chore', title: 'Wash the car', every: 'weekly', due: '2026-12-10', lastDone: '', done: false },                // later: hidden
  { id: 'h', kind: 'note', title: 'Wifi' },
  { id: 'i', kind: 'chore', title: 'Put the bins out', every: 'weekly', due: '2026-12-09', lastDone: '', done: false },
];
const ch = L.selectChores(hh, T);
ok(ch.map((x) => x.id).join() === 'b,a,f,c,d', `chores: overdue, today, any time, then done today (got ${ch.map((x) => x.id).join()})`);
ok(ch.find((x) => x.id === 'b').overdue && !ch.find((x) => x.id === 'a').overdue, 'overdue flag');
ok(ch.filter((x) => x.done).map((x) => x.id).join() === 'c,d', 'ticked today shows as done (repeating and one-off)');
ok(L.findBin(hh, [], T) && L.findBin(hh, [], T).day === 'tomorrow' && L.findBin(hh, [], T).label === 'Put the bins out', 'bin card from a "bins" chore due tomorrow');
ok(L.findBin(hh, [], '2026-12-09').day === 'today', '…and "today" on the day');
ok(L.findBin([{ ...hh[8], due: '2026-12-09', lastDone: '2026-12-09', every: 'weekly' }], [], '2026-12-09') === null, 'ticked today: no bin card');
{ const b = L.findBin([], [{ id: 'r', kind: 'reminder', title: 'Recycling collection', date: '2026-12-02', repeat: 'weekly' }], T); ok(b && b.day === 'tomorrow', 'repeating bin reminder (weekly from Wed 2 Dec) → tomorrow on Tue 8th'); }
ok(L.findBin([], [{ id: 'x', kind: 'bill', title: 'Bin collection charge', date: '2026-12-09' }], T) === null, 'bills never make a bin card');
ok(L.findBin([{ id: 'z', kind: 'chore', title: 'Cabinet doors', due: '2026-12-09', every: '' }], [], T) === null, '"Cabinet" is not a bin');
const now = new Date(2026, 11, 8, 13, 0);
const rem = [
  { id: '1', kind: 'event', title: 'Dentist', date: '2026-12-08', time: '09:00' },            // passed
  { id: '2', kind: 'event', title: 'School pick-up', date: '2026-12-08', time: '15:15' },
  { id: '3', kind: 'reminder', title: 'Call Mum', date: '2026-12-08', time: '' },             // all day today
  { id: '4', kind: 'bill', title: 'Council tax', date: '2026-12-08', time: '14:00' },         // bill: never shown
  { id: '5', kind: 'event', title: 'Swimming', date: '2026-12-01', time: '18:30', repeat: 'weekly' },   // repeats → today 18:30
  { id: '6', kind: 'event', title: 'Parents’ evening', date: '2026-12-09', time: '17:00' },
  { id: '7', kind: 'reminder', title: 'Done thing', date: '2026-12-08', time: '16:00', done: true },
  { id: '8', kind: 'event', title: 'Far away', date: '2027-03-01', time: '10:00' },
];
const up = L.selectUpcoming(rem, now, 3);
ok(up.map((x) => x.id).join() === '3,2,5', `upcoming: all-day first, then by time; passed, done and bills left out (got ${up.map((x) => x.id).join()})`);
ok(L.selectUpcoming(rem, now, 9).map((x) => x.id).join() === '3,2,5,6', 'tomorrow next; more than 14 days ahead left out');
ok(L.selectUpcoming(rem, now, 9).find((x) => x.id === '6').day === 'Tomorrow' && up[1].day === '', 'day labels');
ok(L.selectUpcoming([{ id: 'w', kind: 'event', title: 'Gym', date: '2026-12-11', time: '07:00' }], now)[0].day === 'Fri', 'weekday label');
const sh = L.selectShopping([{ id: 's1', name: 'Milk', checked: true, createdAt: '1' }, { id: 's2', name: 'Bread', checked: false, createdAt: '2' }, { id: 's3', name: 'Eggs', quantity: '12', checked: false, createdAt: '3' }, { id: 's4', name: '' }]);
ok(sh.map((x) => x.name).join() === 'Bread,Eggs (12),Milk' && sh[2].got && !sh[0].got, 'shopping: still to get first, with quantity; empty names dropped');
ok(L.ymd(new Date(2026, 0, 5)) === '2026-01-05', 'ymd');
// 0.42.0
ok(L.upWhen({ day: '', time: '09:15' }) === '9:15' && L.upWhen({ day: 'Thu', time: '14:00' }) === 'Thu 2:00pm', 'coming up: times');
ok(L.upWhen({ day: '', time: '' }) === 'All day' && L.upWhen({ day: 'Fri', time: '' }) === 'Fri', 'coming up: all day today says "All day"; other days just the day');
ok(L.isNight(at(22, 0)) && L.isNight(at(3, 0)) && !L.isNight(at(6, 0)) && !L.isNight(at(21, 59)), 'night clock 22:00–06:00 by default');
ok(L.isNight(at(13, 0), 12 * 60, 14 * 60) && !L.isNight(at(15, 0), 12 * 60, 14 * 60), 'night hours that don’t cross midnight');
ok(!L.isNight(at(23, 0), 600, 600), 'same start and end = off');
ok(JSON.stringify(L.selectShopping([{ id: 'a', name: 'Milk', checked: false, ownerId: 'u2', createdAt: '1' }])) === '[{"id":"a","ownerId":"u2","name":"Milk","got":false}]', 'shopping items keep their owner (for tapping a partner’s item)');
console.log(`display_logic: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
