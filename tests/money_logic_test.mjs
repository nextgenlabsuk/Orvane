// Money logic: node tests/money_logic_test.mjs
import { parseAmount, formatPence, penceToInput, amountMap, billGroups, monthSummary, dueLabel } from '../app/js/money-logic.js';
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
ok('summary: to pay = Rent 800 + Energy 120 (Council tax and Last-month have no amount)', s.toPay === 92000, JSON.stringify(s));
ok('summary: paid = Phone 30', s.paid === 3000);
ok('summary: missing counts bills with no amount', s.missing === 2 && s.open === 4, JSON.stringify(s));
ok('dueLabel', dueLabel('2026-12-10', T) === 'Due today' && dueLabel('2026-12-11', T) === 'Due tomorrow' && dueLabel('2026-12-07', T) === '3 days overdue' && dueLabel('2026-12-20', T) === 'Due in 10 days');
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
