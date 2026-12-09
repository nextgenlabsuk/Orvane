// Money logic: node tests/money_logic_test.mjs
import { parseAmount, formatPence, penceToInput, amountMap, billGroups, monthSummary, dueLabel, budgetMap, budgetSummary, spendInMonth, shiftMonth, catLabel, BUDGET_CATS, incomeDatesInMonth, incomeInMonth, nextPay, monthOverview, freqLabel } from '../app/js/money-logic.js';
import { normalise, encode, decode } from '../app/js/household-logic.js';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok('parse 12', parseAmount('12') === 1200);
ok('parse 12.5', parseAmount('12.5') === 1250);
ok('parse £1,234.56', parseAmount('£1,234.56') === 123456);
ok('parse 0.05', parseAmount('0.05') === 5);
ok('parse rejects empty / text / negative / 3 decimals', [parseAmount(''), parseAmount('abc'), parseAmount('-5'), parseAmount('1.234')].every((x) => x === null));
ok('parse rejects absurdly large', parseAmount('1000000') === null && parseAmount('999999.99') === 99999999);
ok('parse 0.1+0.2 style has no float error', parseAmount('0.30') === 30 && parseAmount('19.99') === 1999);
ok('format', formatPence(1250) === '£12.50' && formatPence(5) === '£0.05' && formatPence(123456789 % 100000000) === '£234,567.89' && formatPence(0) === '£0.00');
ok('input form', penceToInput(1250) === '12.50' && penceToInput(5) === '0.05');

const rec = normalise({ kind: 'amount', title: 'bill-1', pence: 4550 });
ok('amount record normalises', rec && rec.kind === 'amount' && rec.pence === 4550 && rec.title === 'bill-1');
ok('amount record rejects bad pence', normalise({ kind: 'amount', title: 'b', pence: -1 }) === null && normalise({ kind: 'amount', title: 'b', pence: 1.5 }) === null && normalise({ kind: 'amount', title: '', pence: 5 }) === null);
ok('amount encode/decode round trip', decode('amount', encode(rec)).pence === 4550);
ok('amount decode of junk is safe', decode('amount', 'not json').pence === 0);
ok('amount value fits the 500 character column', encode(rec).length < 40);

const T = '2026-12-10';
const bills = [
  { id: 'a', kind: 'bill', title: 'Rent', date: '2026-12-01', done: false },
  { id: 'b', kind: 'bill', title: 'Energy', date: '2026-12-12', done: false },
  { id: 'c', kind: 'bill', title: 'Council tax', date: '2026-12-28', done: false },
  { id: 'd', kind: 'bill', title: 'Phone', date: '2026-12-03', done: true },
  { id: 'e', kind: 'bill', title: 'Old', date: '2026-01-03', done: true },
  { id: 'f', kind: 'reminder', title: 'Not a bill', date: '2026-12-11', done: false },
  { id: 'g', kind: 'bill', title: 'Last month unpaid', date: '2026-11-20', done: false },
];
const g = billGroups(bills, T);
ok('groups: overdue includes earlier-month unpaid', eq(g.overdue.map((b) => b.id), ['g', 'a']), g.overdue.map((b) => b.id).join());
ok('groups: due soon / later', eq(g.soon.map((b) => b.id), ['b']) && eq(g.later.map((b) => b.id), ['c']));
ok('groups: paid recent only, non-bills ignored', eq(g.paid.map((b) => b.id), ['d']));
const am = amountMap([{ id: 'r1', kind: 'amount', title: 'a', pence: 80000 }, { id: 'r2', kind: 'amount', title: 'b', pence: 12000 }, { id: 'r3', kind: 'amount', title: 'd', pence: 3000 }, { id: 'r4', kind: 'note', title: 'x', text: '' }]);
ok('amountMap ignores other kinds', am.size === 3 && am.get('a').pence === 80000 && am.get('a').recId === 'r1');
const s = monthSummary(bills, am, T);
ok('summary: to pay = Rent 800 + Energy 120 (Council tax has no amount; last month’s is left out)', s.toPay === 92000, JSON.stringify(s));
ok('summary: paid = Phone 30', s.paid === 3000);
ok('summary: missing counts bills with no amount, last month’s unpaid is only noted (0.52.0)', s.missing === 1 && s.open === 3 && s.older === 1, JSON.stringify(s));
ok('dueLabel', dueLabel('2026-12-10', T) === 'Due today' && dueLabel('2026-12-11', T) === 'Due tomorrow' && dueLabel('2026-12-07', T) === '3 days overdue' && dueLabel('2026-12-20', T) === 'Due in 10 days');

// ---- budget ----
const sp = normalise({ kind: 'spend', title: 'Tesco', pence: 2350, date: '2026-12-05', cat: 'food' });
ok('spend record normalises', sp && sp.kind === 'spend' && sp.pence === 2350 && sp.date === '2026-12-05' && sp.cat === 'food');
ok('spend rejects zero, bad date', normalise({ kind: 'spend', title: 'x', pence: 0, date: '2026-12-05', cat: 'food' }) === null && normalise({ kind: 'spend', title: 'x', pence: 5, date: 'nope', cat: 'food' }) === null);
ok('spend unknown category becomes other', normalise({ kind: 'spend', title: 'x', pence: 5, date: '2026-12-05', cat: 'zzz' }).cat === 'other');
const sr = decode('spend', encode(sp));
ok('spend encode/decode round trip', sr.pence === 2350 && sr.date === '2026-12-05' && sr.cat === 'food' && encode(sp).length < 80);
ok('budget record needs a real category and pence > 0', normalise({ kind: 'budget', title: 'food', pence: 20000 }).pence === 20000 && normalise({ kind: 'budget', title: 'pets', pence: 5 }) === null && normalise({ kind: 'budget', title: 'food', pence: 0 }) === null);
ok('budget decode round trip', decode('budget', encode({ kind: 'budget', pence: 20000 })).pence === 20000);
ok('shiftMonth', shiftMonth('2026-12', 1) === '2027-01' && shiftMonth('2026-01', -1) === '2025-12' && shiftMonth('2026-12', 0) === '2026-12');
ok('catLabel', catLabel('food') === 'Food & drink' && catLabel('nonsense') === 'Other' && BUDGET_CATS.length === 8);
const H = [
  { id: 'b1', kind: 'budget', title: 'food', pence: 20000 }, { id: 'b2', kind: 'budget', title: 'bills', pence: 90000 }, { id: 'b3', kind: 'budget', title: 'fun', pence: 5000 },
  { id: 's1', kind: 'spend', title: 'Tesco', pence: 16500, date: '2026-12-02', cat: 'food' }, { id: 's2', kind: 'spend', title: 'Lidl', pence: 4000, date: '2026-12-09', cat: 'food' },
  { id: 's3', kind: 'spend', title: 'Cinema', pence: 6000, date: '2026-12-06', cat: 'fun' }, { id: 's4', kind: 'spend', title: 'Old', pence: 999, date: '2026-11-30', cat: 'food' },
  { id: 's5', kind: 'spend', title: 'Bus', pence: 1000, date: '2026-12-07', cat: 'transport' },
];
ok('budgetMap', budgetMap(H).size === 3 && budgetMap(H).get('food').pence === 20000);
ok('spendInMonth is this month only, newest first', eq(spendInMonth(H, '2026-12').map((e) => e.id), ['s2', 's5', 's3', 's1']));
const B = budgetSummary(H, bills, am, '2026-12');
const rowOf = (c) => B.rows.find((r) => r.cat === c);
ok('food: spent 205, over the 200 budget', rowOf('food').spent === 20500 && rowOf('food').state === 'over' && rowOf('food').left === -500 && rowOf('food').pct === 100);
ok('fun: 60 of 50 is over', rowOf('fun').state === 'over');
ok('bills: only paid bills with an amount count as spent (Phone 30)', rowOf('bills').spent === 3000);
ok('bills (0.54.0): Rent + Energy are due, so 30 + 920 of 900 is "near" and free is -50', rowOf('bills').due === 92000 && rowOf('bills').free === -5000 && rowOf('bills').state === 'near', JSON.stringify(rowOf('bills')));
ok('transport has spend but no budget', rowOf('transport').state === 'none' && rowOf('transport').spent === 1000);
ok('totals add up', B.totalLimit === 115000 && B.totalSpent === 20500 + 6000 + 3000 + 1000 && B.left === B.totalLimit - B.totalSpent, JSON.stringify([B.totalLimit, B.totalSpent]));
const near = budgetSummary([{ id: 'b', kind: 'budget', title: 'food', pence: 10000 }, { id: 's', kind: 'spend', title: 'x', pence: 8500, date: '2026-12-01', cat: 'food' }], [], new Map(), '2026-12');
ok('85% of budget is "near"', near.rows[0].state === 'near' && near.rows[0].pct === 85);
ok('another month is separate', budgetSummary(H, bills, am, '2026-11').rows.find((r) => r.cat === 'food').spent === 999);

// ---- income + overview ----
const inc = normalise({ kind: 'income', title: 'Wages', pence: 145000, freq: 'monthly', date: '2026-11-28' });
ok('income record normalises', inc && inc.pence === 145000 && inc.freq === 'monthly' && inc.date === '2026-11-28');
ok('income rejects zero, bad date, blank name', normalise({ kind: 'income', title: 'x', pence: 0, freq: 'monthly', date: '2026-11-28' }) === null && normalise({ kind: 'income', title: 'x', pence: 5, freq: 'monthly', date: 'bad' }) === null && normalise({ kind: 'income', title: '', pence: 5, freq: 'monthly', date: '2026-11-28' }) === null);
ok('income unknown frequency becomes monthly', normalise({ kind: 'income', title: 'x', pence: 5, freq: 'zzz', date: '2026-11-28' }).freq === 'monthly');
const ir = decode('income', encode(inc));
ok('income encode/decode round trip', ir.pence === 145000 && ir.freq === 'monthly' && ir.date === '2026-11-28' && encode(inc).length < 80);
ok('monthly pay lands on the same day each month, never before the first pay', eq(incomeDatesInMonth(inc, '2026-12'), ['2026-12-28']) && eq(incomeDatesInMonth(inc, '2026-11'), ['2026-11-28']) && eq(incomeDatesInMonth(inc, '2026-10'), []));
ok('monthly pay on the 31st lands on the last day of short months', eq(incomeDatesInMonth({ date: '2026-01-31', freq: 'monthly' }, '2026-02'), ['2026-02-28']) && eq(incomeDatesInMonth({ date: '2026-01-31', freq: 'monthly' }, '2028-02'), ['2028-02-29']));
ok('weekly pay lands 4 or 5 times', eq(incomeDatesInMonth({ date: '2026-12-04', freq: 'weekly' }, '2026-12'), ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25']) && incomeDatesInMonth({ date: '2026-01-02', freq: 'weekly' }, '2026-05').length === 5);
ok('fortnightly pay counts forward from an earlier date', eq(incomeDatesInMonth({ date: '2026-11-13', freq: 'fortnightly' }, '2026-12'), ['2026-12-11', '2026-12-25']));
ok('4-weekly pay', eq(incomeDatesInMonth({ date: '2026-11-20', freq: 'fourweekly' }, '2026-12'), ['2026-12-18']) && eq(incomeDatesInMonth({ date: '2026-11-20', freq: 'fourweekly' }, '2027-01'), ['2027-01-15']));
ok('one-off pay only lands in its month', eq(incomeDatesInMonth({ date: '2026-12-20', freq: 'once' }, '2026-12'), ['2026-12-20']) && eq(incomeDatesInMonth({ date: '2026-12-20', freq: 'once' }, '2027-01'), []));
ok('pay never lands before its first date', eq(incomeDatesInMonth({ date: '2026-12-20', freq: 'weekly' }, '2026-12'), ['2026-12-20', '2026-12-27']) && eq(incomeDatesInMonth({ date: '2026-12-20', freq: 'weekly' }, '2026-11'), []));
const IH = [inc, { id: 'i2', kind: 'income', title: 'Child benefit', pence: 9000, freq: 'fourweekly', date: '2026-12-01' }, ...H];
ok('incomeInMonth sorted by date', eq(incomeInMonth(IH, '2026-12').map((p) => p.title + p.date), ['Child benefit2026-12-01', 'Child benefit2026-12-29', 'Wages2026-12-28'].sort((a, b) => a.slice(-10).localeCompare(b.slice(-10)))), JSON.stringify(incomeInMonth(IH, '2026-12').map((p) => p.date)));
ok('nextPay', nextPay(IH, '2026-12-10').date === '2026-12-28' && nextPay(IH, '2026-12-29').date === '2026-12-29' && nextPay([], '2026-12-10') === null);
const OV = monthOverview(IH, bills, am, '2026-12', true);
ok('overview: income = 1450 + 2 x 90', OV.incomeTotal === 145000 + 18000 && OV.incomeCount === 3, JSON.stringify(OV));
ok('overview: bills = Rent 800 + Energy 120 + Phone 30 (Council tax has no amount)', OV.bills === 95000 && OV.billsMissing === 1 && OV.billCount === 4, JSON.stringify(OV));
ok('overview: spending counts when Premium', OV.spending === 20500 + 6000 + 1000 && OV.left === 163000 - 95000 - 27500 && OV.leftAfterBills === 163000 - 95000);
ok('overview: free plan ignores spending', monthOverview(IH, bills, am, '2026-12', false).spending === 0);
ok('overview: nothing set gives zero, not NaN', monthOverview([], [], new Map(), '2026-12', true).left === 0);
ok('overview can go negative', monthOverview([{ id: 'x', kind: 'income', title: 'a', pence: 10000, freq: 'once', date: '2026-12-01' }], bills, am, '2026-12', false).leftAfterBills < 0);
ok('freqLabel', freqLabel('fortnightly') === 'Every 2 weeks' && freqLabel('x') === 'Every month');
{ const { billsInMonth, monthOverview } = await import('../app/js/money-logic.js');
  const rem = [{ id: 'a', kind: 'bill', date: '2026-11-23', repeat: 'monthly', done: true }, { id: 'b', kind: 'bill', date: '2026-12-05', repeat: '' }, { id: 'c', kind: 'bill', date: '2026-10-01', repeat: '' }];
  const am = new Map([['a', { pence: 4967 }], ['b', { pence: 1000 }], ['c', { pence: 999 }]]);
  const t = (n, c) => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
  t('monthly bill repeats into later months', billsInMonth(rem, '2026-12').length === 2);
  t('bill does not appear before its start', billsInMonth(rem, '2026-10').length === 1 && billsInMonth(rem, '2026-11').length === 1);
  { const { monthSummary } = await import('../app/js/money-logic.js'); const m = monthSummary(rem, am, '2026-12-06'); t('bills summary counts a monthly bill in a later month as still to pay; older unpaid only noted', m.toPay === 4967 + 1000 && m.open === 2 && m.older === 1 && m.olderPence === 999, JSON.stringify(m)); }
  { const { inheritAmounts } = await import('../app/js/money-logic.js');
    const real = [{ id: 'n', kind: 'bill', title: 'Cabot', date: '2026-11-23', repeat: 'monthly', done: true }, { id: 'd', kind: 'bill', title: 'Cabot', date: '2026-12-23', repeat: 'monthly', done: false }];
    const am2 = new Map([['n', { recId: 'r', pence: 4967 }]]);
    t('a created next payment is not counted twice', billsInMonth(real, '2026-12').length === 1 && billsInMonth(real, '2026-12')[0].projected === false);
    t('the following month is projected from the newest payment', billsInMonth(real, '2027-01').length === 1 && billsInMonth(real, '2027-01')[0].projected === true);
    t('the next payment copies the amount from the last one', inheritAmounts(real, am2).get('d').pence === 4967 && inheritAmounts(real, am2).get('d').inherited === true);
    t('its own amount wins over the copy', inheritAmounts(real, new Map([...am2, ['d', { recId: 'x', pence: 5000 }]])).get('d').pence === 5000);
    t('Dec overview takes only one Cabot bill off', monthOverview([], real, inheritAmounts(real, am2), '2026-12', false).bills === 4967); }
  t('overview takes repeating bill off', monthOverview([], rem, am, '2026-12', false).bills === 5967); }

// ---- money month: payday to payday ----
{ const M = await import('../app/js/money-logic.js');
  ok('payday 1 = the calendar month', eq(M.periodFor('2026-12', 1), { ym: '2026-12', from: '2026-12-01', to: '2026-12-31' }));
  ok('payday 14: 14 Dec to 13 Jan', eq(M.periodFor('2026-12', 14), { ym: '2026-12', from: '2026-12-14', to: '2027-01-13' }));
  ok('payday 31 starts on the last day of short months', M.periodFor('2027-01', 31).to === '2027-02-27' && M.periodFor('2027-02', 31).from === '2027-02-28' && M.periodFor('2028-02', 31).from === '2028-02-29');
  ok('a date before payday belongs to the previous money month', M.periodKeyFor('2026-12-13', 14) === '2026-11' && M.periodKeyFor('2026-12-14', 14) === '2026-12' && M.periodKeyFor('2026-12-07', 1) === '2026-12');
  ok('periods run on with no gaps', M.periodFor('2026-11', 14).to === '2026-12-13');
  ok('labels', M.periodLabel('2026-12', 14) === '14 Dec – 13 Jan' && M.periodLabel('2026-12', 1) === 'December 2026');
  ok('ordinals', ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '14th', '21st', '22nd', '23rd', '31st'].join() === [1, 2, 3, 4, 11, 12, 13, 14, 21, 22, 23, 31].map(M.ordinal).join());
  ok('bad pay days fall back to 1', [0, 32, 'x', null].every((x) => M.cleanPayDay(x) === 1) && M.cleanPayDay(14) === 14);
  ok('suggested pay day = the biggest monthly pay', M.suggestedPayDay([{ kind: 'income', freq: 'monthly', date: '2026-11-14', pence: 150000, title: 'Wages' }, { kind: 'income', freq: 'monthly', date: '2026-11-03', pence: 9000, title: 'Child benefit' }, { kind: 'income', freq: 'weekly', date: '2026-11-01', pence: 999999, title: 'x' }]) === 14 && M.suggestedPayDay([]) === 0);
  const rem = [{ kind: 'bill', id: 'r', title: 'Rent', date: '2026-12-14', repeat: 'monthly' }, { kind: 'bill', id: 'e', title: 'EDF', date: '2026-12-16' }, { kind: 'bill', id: 'v', title: 'Very', date: '2027-01-21' }, { kind: 'bill', id: 'g', title: 'Gym', date: '2027-01-05' }];
  const am = new Map([['r', { pence: 48800 }], ['e', { pence: 20271 }], ['v', { pence: 3819 }], ['g', { pence: 2000 }]]);
  ok('bills between paydays', M.billsInRange(rem, '2026-12-14', '2027-01-13').map((x) => x.bill.id).sort().join() === 'e,g,r');
  const inc = [{ kind: 'income', id: 'w', title: 'Wages', pence: 150000, freq: 'monthly', date: '2026-11-14' }];
  const o = M.monthOverview(inc, rem, am, '2026-12', false, 14);
  ok('overview 14 Dec – 13 Jan: one wage in, Rent + EDF + Gym out', o.incomeTotal === 150000 && o.incomeCount === 1 && o.bills === 48800 + 20271 + 2000 && o.billCount === 3, JSON.stringify(o));
  ok('calendar overview unchanged by default', M.monthOverview(inc, rem, am, '2026-12', false).bills === 48800 + 20271);
  const sm = M.monthSummary(rem, am, '2026-12-20', 14);
  ok('Bills summary follows the money month', sm.toPay === 48800 + 20271 + 2000 && sm.open === 3, JSON.stringify(sm));
  const items = [{ kind: 'spend', id: 's1', title: 'Tesco', pence: 5000, cat: 'food', date: '2027-01-10' }, { kind: 'spend', id: 's2', title: 'Asda', pence: 700, cat: 'food', date: '2027-01-14' }];
  ok('budget counts spending between paydays', M.budgetSummary(items, [], new Map(), '2026-12', 14).totalSpent === 5000 && M.budgetSummary(items, [], new Map(), '2027-01', 14).totalSpent === 700);
  ok('income in range', M.incomeInRange(inc, '2026-12-14', '2027-01-13').length === 1 && M.incomeInRange(inc, '2026-12-15', '2027-01-13').length === 0);
}

// ---- pay added before its date still counts the payment just before it was added ----
{ const M = await import('../app/js/money-logic.js');
  const w = { kind: 'income', id: 'w', title: 'Wages', pence: 150000, freq: 'monthly', date: '2026-12-14', createdAt: '2026-12-07T20:00:00.000Z' };
  ok('monthly: added 7 Dec as "14 Dec" also counts 14 Nov', M.payStart(w) === '2026-11-14' && eq(M.incomeDatesInMonth(w, '2026-11'), ['2026-11-14']) && eq(M.incomeDatesInMonth(w, '2026-10'), []));
  ok('so the money month 14 Nov – 13 Dec has the wage', M.monthOverview([w], [], new Map(), '2026-11', false, 14).incomeTotal === 150000);
  ok('added on or after its date: unchanged', M.payStart({ ...w, createdAt: '2026-12-20T09:00:00Z' }) === '2026-12-14' && M.payStart({ ...w, createdAt: '' }) === '2026-12-14');
  ok('one-off pay never counts back', M.payStart({ ...w, freq: 'once' }) === '2026-12-14');
  const ca = { kind: 'income', id: 'c', title: 'Carers', pence: 8315, freq: 'weekly', date: '2026-12-11', createdAt: '2026-12-07T20:00:00Z' };
  ok('weekly: counts back to the Friday before it was added', M.payStart(ca) === '2026-12-04' && eq(M.incomeDatesInMonth(ca, '2026-12'), ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25']) && eq(M.incomeDatesInMonth(ca, '2026-11'), []));
  ok('monthly on the 31st added mid-Feb counts 31 Jan', M.payStart({ ...w, date: '2027-03-31', createdAt: '2027-02-15T00:00:00Z' }) === '2027-01-31');
}

// 0.47.0: safe to spend + timeline
{
  const M = await import('../app/js/money-logic.js');
  const items = [{ kind: 'income', id: 'w', title: 'Wages', date: '2026-11-25', freq: 'monthly', pence: 200000, createdAt: '2026-11-01' },
    { kind: 'income', id: 'cb', title: 'Child benefit', date: '2026-12-01', freq: 'fourweekly', pence: 10000, createdAt: '2026-11-01' },
    { kind: 'amount', id: 'x1', title: 'rent', pence: 80000 }, { kind: 'amount', id: 'x2', title: 'ct', pence: 15000 }, { kind: 'amount', id: 'x3', title: 'old', pence: 3000 },
    { kind: 'spend', id: 's1', title: 'Shop', cat: 'food', date: '2026-12-05', pence: 4500 }];
  const rem = [{ id: 'rent', kind: 'bill', title: 'Rent', date: '2026-12-01', repeat: 'monthly', done: true },
    { id: 'ct', kind: 'bill', title: 'Council tax', date: '2026-12-15', repeat: 'monthly', done: false },
    { id: 'tv', kind: 'bill', title: 'TV', date: '2026-12-20', repeat: '', done: false }];
  const am = M.amountMap(items);
  const w = M.payWindow(items, '2026-12-09');
  ok('pay window follows the main (biggest) pay, not the small benefit', w.from === '2026-11-25' && w.to === '2026-12-24' && w.by === 'pay', JSON.stringify(w));
  ok('pay window with a pay day set = the money month', eq(M.payWindow(items, '2026-12-09', 25), { from: '2026-11-25', to: '2026-12-24', by: 'payday' }));
  ok('pay window without regular pay = calendar month', eq(M.payWindow([], '2026-12-09'), { from: '2026-12-01', to: '2026-12-31', by: 'month' }));
  const s = M.safeToSpend(items, rem, am, '2026-12-09');
  ok('safe: pay since last payday minus bills to payday', s.moneyIn === 210000 && s.bills === 95000 && s.safe === 115000, JSON.stringify(s));
  ok('safe: bill without an amount is counted as missing', s.missing === 1);
  ok('safe: per day over the days left (incl. today)', s.days === 16 && s.perDay === Math.floor(115000 / 16));
  ok('safe: bills still to come', s.ahead === 15000 && s.aheadCount === 1);
  ok('safe: free plan ignores logged spending', s.spending === 0);
  const sp = M.safeToSpend(items, rem, am, '2026-12-09', 1, true);
  ok('safe: Premium takes off spending since payday', sp.spending === 4500 && sp.safe === 110500);
  const od = M.safeToSpend(items, [...rem, { id: 'old', kind: 'bill', title: 'Old', date: '2026-11-10', done: false }], am, '2026-12-09');
  ok('safe: an older unpaid bill is not taken off, only noted (0.52.0)', od.safe === s.safe && od.older === 1, JSON.stringify(od));
  const neg = M.safeToSpend(items, rem, M.amountMap([...items, { kind: 'amount', id: 'x9', title: 'tv', pence: 500000 }]), '2026-12-09');
  ok('safe: can go negative, no per-day', neg.safe < 0 && neg.perDay === 0);
  ok('safe: payday itself counts the new pay', M.safeToSpend(items, rem, am, '2026-12-25').moneyIn === 200000);
  ok('safe: no pay at all', M.safeToSpend([], [], new Map(), '2026-12-09').hasPay === false);
  const tl = M.moneyTimeline(items, rem, am, '2026-11', 25, '2026-12-09');
  ok('timeline: rows in date order, pay first on a day', eq(tl.rows.map((r) => `${r.date}:${r.title}`), ['2026-11-25:Wages', '2026-12-01:Child benefit', '2026-12-01:Rent', '2026-12-15:Council tax', '2026-12-20:TV']), JSON.stringify(tl.rows.map((r) => r.date + r.title)));
  ok('timeline: running total', eq(tl.rows.map((r) => r.balance), [200000, 210000, 130000, 115000, 115000]) && tl.end === 115000);
  ok('timeline: paid / past flags', tl.rows[2].paid === true && tl.rows[2].past === true && tl.rows[3].past === false && tl.pastCount === 3);
  ok('timeline: no-amount bill listed with null', tl.rows[4].pence === null);
  const nx = M.moneyTimeline(items, rem, am, '2026-12', 25, '2026-12-09');
  ok('timeline: next month projects repeating bills', nx.rows.some((r) => r.title === 'Rent' && r.projected && r.date === '2027-01-01'));
}

// 0.48.0: direct debits
{
  const M = await import('../app/js/money-logic.js');
  const H = await import('../app/js/household-logic.js');
  const r = H.normalise({ kind: 'amount', title: 'b1', pence: 1500, dd: true });
  ok('dd: normalise keeps it', r.dd === true && H.normalise({ kind: 'amount', title: 'b1', pence: 1500, dd: 'yes' }).dd === undefined);
  ok('dd: encode/decode round trip', H.encode(r) === '{"a":1500,"dd":1}' && H.decode('amount', H.encode(r)).dd === true);
  ok('dd: old rows without it are fine', H.decode('amount', '{"a":200}').dd === undefined && H.encode({ kind: 'amount', pence: 200 }) === '{"a":200}');
  const items = [{ kind: 'amount', id: 'x', title: 'b1', pence: 1000, dd: true }, { kind: 'amount', id: 'y', title: 'c1', pence: 500 }];
  const rem = [{ id: 'b1', kind: 'bill', title: 'Rent', date: '2026-11-01', repeat: 'monthly', done: true },
    { id: 'b2', kind: 'bill', title: 'Rent', date: '2026-12-01', repeat: 'monthly', done: false },
    { id: 'b3', kind: 'bill', title: 'Rent', date: '2027-01-01', repeat: 'monthly', done: false },
    { id: 'c1', kind: 'bill', title: 'Phone', date: '2026-12-02', repeat: 'monthly', done: false },
    { id: 'o1', kind: 'bill', title: 'Old', date: '2026-06-01', repeat: '', done: false, ownerId: 'p' }];
  const am = M.inheritAmounts(rem, M.amountMap([...items, { kind: 'amount', id: 'z', title: 'o1', pence: 1, dd: true }]));
  ok('dd: copied to the next payment of the same bill', am.get('b2').dd === true && am.get('b2').inherited === true);
  ok('dd: due ones only (not future, not without dd, not too old)', JSON.stringify(M.directDebitsDue(rem, am, '2026-12-09')) === '["b2"]');
  ok('dd: a partner’s bill waits until the day after it’s due (0.57.0)', M.directDebitsDue([{ ...rem[1], ownerId: 'p' }], am, rem[1].date, (b) => b.ownerId === 'p').length === 0
    && M.directDebitsDue([{ ...rem[1], ownerId: 'p' }], am, '2026-12-09', (b) => b.ownerId === 'p').length === 1);
  ok('dd: due today counts', JSON.stringify(M.directDebitsDue(rem, am, '2026-12-01')) === '["b2"]');
}

{ // 0.50.0: bills added with their NEXT due date still count the payment made earlier in the same money month (Luke, 9 Dec)
  const M = await import('../app/js/money-logic.js');
  const added = '2026-12-08T10:00:00.000Z';
  const rem = [
    { id: 'rent', kind: 'bill', title: 'Rent', date: '2026-12-14', repeat: 'monthly', done: false, createdAt: added },
    { id: 'edf', kind: 'bill', title: 'EDF energy', date: '2026-12-16', repeat: 'monthly', done: false, createdAt: added },
    { id: 'cab', kind: 'bill', title: 'Cabot financial', date: '2026-11-23', repeat: 'monthly', done: false, createdAt: added },
    { id: 'gym', kind: 'bill', title: 'Gym', date: '2026-12-10', repeat: 'weekly', done: false, createdAt: added },
    { id: 'tv', kind: 'bill', title: 'TV licence', date: '2027-03-01', repeat: 'yearly', done: false, createdAt: added },
    { id: 'new', kind: 'bill', title: 'New loan', date: '2027-02-14', repeat: 'monthly', done: false, createdAt: added },
    { id: 'one', kind: 'bill', title: 'Parking fine', date: '2026-12-20', repeat: '', done: false, createdAt: added },
    { id: 'old', kind: 'bill', title: 'No date added', date: '2026-12-15', repeat: 'monthly', done: false },
  ];
  const amounts = M.amountMap(rem.map((b, i) => ({ kind: 'amount', id: 'a' + i, title: b.id, pence: { rent: 48800, edf: 20271, cab: 4967, gym: 1000, tv: 16950, new: 5000, one: 3000, old: 700 }[b.id] })));
  const nov = M.billsInRange(rem, '2026-11-14', '2026-12-13');
  const bf = nov.filter((x) => x.backfill).map((x) => `${x.bill.id}@${x.date}`).sort();
  ok('backfill: rent 14 Nov, EDF 16 Nov and the gym on 3 Dec (one before it was added)', eq(bf, ['edf@2026-11-16', 'gym@2026-12-03', 'rent@2026-11-14']), JSON.stringify(bf));
  ok('backfill: not for a bill dated before it was added (Cabot), a future-start bill, a one-off, or a record with no "added" date',
    !bf.some((x) => /^(cab|new|one|old)@/.test(x)));
  ok('backfill: only one payment back (nothing in October)', M.billsInRange(rem, '2026-10-14', '2026-11-13').filter((x) => x.backfill).length === 0);
  ok('backfill: yearly bill counts last March', M.billsInRange(rem, '2026-03-01', '2026-03-31').some((x) => x.backfill && x.bill.id === 'tv'));
  ok('backfill: nothing doubled once real records exist', M.billsInRange([...rem, { id: 'r0', kind: 'bill', title: 'Rent', date: '2026-11-14', repeat: 'monthly', done: true, createdAt: added }], '2026-11-14', '2026-12-13').filter((x) => x.bill.title === 'Rent').length === 1);

  const income = [{ kind: 'income', id: 'pay', title: 'Wage', pence: 200000, date: '2026-11-14', freq: 'monthly' }];
  const o = M.monthOverview(income, rem, amounts, '2026-11', false, 14);
  ok('overview: the month takes off rent, EDF and gym too', o.bills === 48800 + 20271 + 4967 + 1000 + 1000 && o.left === 200000 - o.bills, JSON.stringify(o));
  const sum = M.monthSummary(rem, amounts, '2026-12-09', 14);
  ok('Bills tab: backfilled payments show under Paid so far, not Still to pay', sum.paid === 48800 + 20271 + 1000 && sum.toPay === 4967 + 1000, JSON.stringify(sum));
  const st = M.safeToSpend(income, rem, amounts, '2026-12-09', 14, false);
  ok('safe to spend: pay in minus every bill in the month', st.safe === 200000 - (48800 + 20271 + 4967 + 1000 + 1000) && st.ahead === 1000, JSON.stringify(st));
  const tl = M.moneyTimeline(income, rem, amounts, '2026-11', 14, '2026-12-09');
  const rentRow = tl.rows.find((r) => r.id === 'rent');
  ok('timeline: rent on 14 Nov, shown as paid', rentRow && rentRow.date === '2026-11-14' && rentRow.paid === true && tl.end === o.left, JSON.stringify(rentRow));
}

{ // 0.52.0: pay month with an end day and months whose payday moved
  const M = await import('../app/js/money-logic.js');
  const P14 = { day: 14 };
  ok('pay month: 14th to the 13th', eq(M.periodFor('2026-11', P14), { ym: '2026-11', from: '2026-11-14', to: '2026-12-13' }));
  ok('pay month: 14 Dec is next month', M.periodKeyFor('2026-12-14', P14) === '2026-12' && M.periodKeyFor('2026-12-13', P14) === '2026-11');
  const E = { day: 14, end: 12 };
  ok('end day: 14 Nov to 12 Dec', eq(M.periodFor('2026-11', E), { ym: '2026-11', from: '2026-11-14', to: '2026-12-12' }));
  ok('end day: 13 Dec is in no month (goes with the one before for "today")', M.periodKeyFor('2026-12-13', E) === '2026-11');
  ok('end day later than the day before payday is ignored (no overlap)', M.periodFor('2026-11', { day: 14, end: 20 }).to === '2026-12-13');
  ok('end day with a calendar month: 1st to the 28th', eq(M.periodFor('2026-12', { day: 1, end: 28 }), { ym: '2026-12', from: '2026-12-01', to: '2026-12-28' }) && M.isPayMonth({ day: 1, end: 28 }));
  const D = { day: 14, dates: { '2026-12': { from: '2026-12-11', to: '2027-01-13' } } };   // paid early on Fri 11 Dec
  ok('own dates win for that month', eq(M.periodFor('2026-12', D), { ym: '2026-12', from: '2026-12-11', to: '2027-01-13', own: true }));
  ok('the month before ends the day before', M.periodFor('2026-11', D).to === '2026-12-10');
  ok('the month after starts the day after', M.periodFor('2027-01', D).from === '2027-01-14');
  ok('today 11 Dec is in the moved month', M.periodKeyFor('2026-12-11', D) === '2026-12' && M.periodKeyFor('2026-12-10', D) === '2026-11');
  ok('late payday: month before stretches to meet it', M.periodFor('2026-11', { day: 14, dates: { '2026-12': { from: '2026-12-15', to: '2027-01-13' } } }).to === '2026-12-14');
  ok('bad own dates are ignored', eq(M.payCfg({ day: 14, dates: { '2026-12': { from: '2026-12-20', to: '2026-12-01' }, x: 1 } }).dates, {}));
  ok('label for own dates', M.periodLabel('2026-12', D) === '11 Dec – 13 Jan');
  // Luke's view on 9 Dec: only bills between the paydays; older unpaid noted, not counted
  const rem = [
    { id: 'rent', kind: 'bill', title: 'Rent', date: '2026-12-14', repeat: 'monthly', done: false },
    { id: 'cab', kind: 'bill', title: 'Cabot', date: '2026-11-23', repeat: '', done: false },
    { id: 'old', kind: 'bill', title: 'Old fine', date: '2026-11-10', repeat: '', done: false },
    { id: 'jan', kind: 'bill', title: 'Car tax', date: '2027-01-02', repeat: '', done: false },
  ];
  const am = new Map([['rent', { pence: 48800 }], ['cab', { pence: 4967 }], ['old', { pence: 3000 }], ['jan', { pence: 1000 }]]);
  const sm = M.monthSummary(rem, am, '2026-12-09', P14);
  ok('Bills: only Cabot counts in 14 Nov–13 Dec', sm.toPay === 4967 && sm.open === 1 && sm.older === 1 && sm.olderPence === 3000, JSON.stringify(sm));
  ok('Bills: next month has rent and car tax', M.monthSummary(rem, am, '2026-12-09', P14, '2026-12').toPay === 48800 + 1000);
  const inc = [{ kind: 'income', id: 'w', title: 'Wage', pence: 200000, date: '2026-11-14', freq: 'monthly' }];
  const st = M.safeToSpend(inc, rem, am, '2026-12-09', P14);
  ok('Safe: wage minus Cabot only', st.safe === 200000 - 4967 && st.older === 1, JSON.stringify(st));
  const stE = M.safeToSpend(inc, rem, am, '2026-12-09', E);
  ok('Safe with an end day: window ends on the 12th', stE.to === '2026-12-12' && stE.days === 4, JSON.stringify(stE));
}
{ // 0.53.0: each bill counts under its own budget category once paid
  const M = await import('../app/js/money-logic.js');
  const items = [
    { kind: 'amount', id: 'a1', title: 'car', pence: 5101, bc: 'transport' },
    { kind: 'amount', id: 'a2', title: 'wifi', pence: 8120 },
    { kind: 'amount', id: 'a3', title: 'tv', pence: 699, bc: 'nonsense' },
    { kind: 'budget', id: 'b1', title: 'transport', pence: 24500 },
  ];
  const rem = [
    { id: 'car', kind: 'bill', title: 'Go Skippy', date: '2026-12-06', repeat: 'monthly', done: true },
    { id: 'car2', kind: 'bill', title: 'Go Skippy', date: '2027-01-06', repeat: 'monthly', done: true },
    { id: 'wifi', kind: 'bill', title: 'Wifi', date: '2026-12-25', done: true },
    { id: 'tv', kind: 'bill', title: 'Disney', date: '2026-12-01', done: true },
  ];
  const am = M.inheritAmounts(rem, M.amountMap(items));
  const dec = M.budgetSummary(items, rem, am, '2026-12'), row = (b, c) => b.rows.find((r) => r.cat === c);
  ok('bill with Transport counts under Transport', row(dec, 'transport').spent === 5101 && row(dec, 'transport').left === 24500 - 5101);
  ok('bill without a category counts under Bills', row(dec, 'bills').spent === 8120 + 699, JSON.stringify(row(dec, 'bills')));
  ok('next repeat copies the category', am.get('car2').bc === 'transport' && row(M.budgetSummary(items, rem, am, '2027-01'), 'transport').spent === 5101);
  ok('cleanBillCat falls back to bills', M.cleanBillCat('x') === 'bills' && M.cleanBillCat('fun') === 'fun');
}
{ // 0.54.0: due, free, what's in each category and a per-day figure
  const M = await import('../app/js/money-logic.js');
  const items = [
    { kind: 'budget', id: 'b1', title: 'food', pence: 40000 }, { kind: 'budget', id: 'b2', title: 'transport', pence: 24500 }, { kind: 'budget', id: 'b3', title: 'bills', pence: 88000 },
    { kind: 'spend', id: 's1', title: 'Aldi', pence: 6000, date: '2026-12-05', cat: 'food' },
    { kind: 'spend', id: 's2', title: 'Fuel', pence: 3000, date: '2026-12-04', cat: 'transport' },
    { kind: 'amount', id: 'a1', title: 'car', pence: 5101, bc: 'transport' }, { kind: 'amount', id: 'a2', title: 'hal', pence: 5856, bc: 'transport' }, { kind: 'amount', id: 'a3', title: 'rent', pence: 48800 },
  ];
  const rem = [
    { id: 'car', kind: 'bill', title: 'Go Skippy', date: '2026-12-06', done: true },
    { id: 'hal', kind: 'bill', title: 'Halfords', date: '2026-12-14', done: false },
    { id: 'rent', kind: 'bill', title: 'Rent', date: '2026-12-14', done: false },
  ];
  const b = M.budgetSummary(items, rem, M.amountMap(items), '2026-12', 1, '2026-12-10'), row = (c) => b.rows.find((r) => r.cat === c);
  const t = row('transport');
  ok('transport: fuel + Go Skippy spent, Halfords due', t.spent === 8101 && t.due === 5856 && t.free === 24500 - 8101 - 5856, JSON.stringify(t));
  ok('transport items in date order with their type', t.items.map((i) => `${i.type}:${i.title}`).join() === 'spend:Fuel,paid:Go Skippy,due:Halfords', JSON.stringify(t.items));
  ok('bar: paid part and due part', t.pct === 33 && t.duePct === 24, `${t.pct} ${t.duePct}`);
  ok('per day: food free 340 over 22 days (10th to 31st) = £15.45', row('food').perDay === Math.floor(34000 / 22) && row('food').daysLeft === 22);
  ok('no per-day figure for Bills', row('bills').perDay === 0 && row('bills').due === 48800);
  ok('no per-day figure when looking at another month', M.budgetSummary(items, rem, M.amountMap(items), '2027-01', 1, '2026-12-10').rows.every((r) => r.perDay === 0));
  ok('totals include what is due', b.totalDue === 5856 + 48800 && b.free === b.totalLimit - b.totalSpent - b.totalDue);
}
{ // 0.55.0: budget still to use (for Spare after budget)
  const M = await import('../app/js/money-logic.js');
  const items = [
    { kind: 'budget', id: 'b1', title: 'food', pence: 40000 }, { kind: 'budget', id: 'b2', title: 'fun', pence: 5000 }, { kind: 'budget', id: 'b3', title: 'bills', pence: 10000 },
    { kind: 'spend', id: 's1', title: 'Aldi', pence: 6000, date: '2026-12-05', cat: 'food' }, { kind: 'spend', id: 's2', title: 'Cinema', pence: 8000, date: '2026-12-05', cat: 'fun' },
    { kind: 'amount', id: 'a1', title: 'rent', pence: 9000 },
  ];
  const b = M.budgetSummary(items, [{ id: 'rent', kind: 'bill', title: 'Rent', date: '2026-12-14', done: false }], M.amountMap(items), '2026-12');
  ok('toCome = food 340 left + bills 10 free; overspent fun adds nothing', b.toCome === 34000 + 1000, String(b.toCome));
}
{ // 0.56.0: the five figures for the kitchen display
  const M = await import('../app/js/money-logic.js');
  const items = [
    { kind: 'income', id: 'i1', title: 'UC', pence: 278760, freq: 'once', date: '2026-12-02' },
    { kind: 'budget', id: 'b1', title: 'food', pence: 40000 }, { kind: 'budget', id: 'b2', title: 'bills', pence: 130000 },
    { kind: 'spend', id: 's1', title: 'Aldi', pence: 6000, date: '2026-12-05', cat: 'food' },
    { kind: 'amount', id: 'a1', title: 'rent', pence: 123514 },
  ];
  const rem = [{ id: 'rent', kind: 'bill', title: 'Rent', date: '2026-12-14', done: false }];
  const f = M.displayFigures(items, rem, M.amountMap(items), '2026-12-09', 1, true);
  ok('display figures: in, bills, spending, left', f.in === 278760 && f.bills === 123514 && f.spending === 6000 && f.left === 278760 - 123514 - 6000 && f.from === '2026-12-01' && f.to === '2026-12-31', JSON.stringify(f));
  ok('display figures: spare = left - what budgets can still spend', f.toCome === 34000 + (130000 - 123514) && f.spare === f.left - f.toCome, JSON.stringify(f));
  const free = M.displayFigures(items, rem, M.amountMap(items), '2026-12-09', 1, false);
  ok('free plan: left after bills, no spare', free.left === 278760 - 123514 && !('spare' in free) && free.spending === 0, JSON.stringify(free));
  ok('only numbers and two dates', Object.keys(f).sort().join() === 'bills,budget,from,in,left,spare,spending,to,toCome' && f.budget === 170000);
}
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
